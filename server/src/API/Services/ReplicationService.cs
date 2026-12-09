using System.Collections.Concurrent;
using System.Globalization;
using API.Infrastructure;

namespace API.Services
{
    /// <summary>One thing wrong (or worth knowing) on a health page.</summary>
    public sealed record HealthIssue(string Severity, string Text);

    /// <summary>The rules that turn replication figures into a verdict. Kept apart from the SQL so they can be tested.</summary>
    public static class ReplicationHealth
    {
        /// <summary>MSdistribution_history / MSlogreader_history runstatus as a word.</summary>
        public static string RunStatus(long? status) => status switch
        {
            1 => "started",
            2 => "succeeded",
            3 => "in progress",
            4 => "idle",
            5 => "retrying",
            6 => "failed",
            null => "no history",
            _ => "unknown",
        };

        /// <summary>The worse of two severities ("error" over "warning" over "ok").</summary>
        public static string Worst(IEnumerable<HealthIssue> issues)
        {
            var worst = "ok";
            foreach (var i in issues)
            {
                if (i.Severity == "error") return "error";
                if (i.Severity == "warning") worst = "warning";
            }
            return worst;
        }

        /// <summary>What is wrong with one agent, if anything.</summary>
        public static IEnumerable<HealthIssue> Agent(string label, bool? running, long? runStatus, DateTime? lastAt, DateTime now)
        {
            if (running == false) yield return new HealthIssue("error", $"{label} is not running. Nothing is being replicated until its SQL Agent job is started again.");
            if (runStatus == 6) yield return new HealthIssue("error", $"{label} reported a failure in its last history row.");
            else if (runStatus == 5) yield return new HealthIssue("warning", $"{label} is retrying after an error.");
            if (running != false && lastAt is DateTime at && (now - at).TotalMinutes >= ReplicationThresholds.SilentAgentMinutes)
                yield return new HealthIssue("warning", $"{label} has not reported for {(long)(now - at).TotalMinutes} minutes (it normally reports at least every 5).");
        }

        /// <summary>What is wrong with one publisher-to-subscriber link apart from its agents.</summary>
        public static IEnumerable<HealthIssue> Link(string name, long? latencyMs, long? undelivered, long? canarySubscriberAgeSeconds, long? canaryPublisherAgeSeconds)
        {
            if (latencyMs >= ReplicationThresholds.LatencyErrorMs) yield return new HealthIssue("error", $"{name}: latency is {Seconds(latencyMs.Value)}.");
            else if (latencyMs >= ReplicationThresholds.LatencyWarningMs) yield return new HealthIssue("warning", $"{name}: latency is {Seconds(latencyMs.Value)}.");

            if (undelivered >= ReplicationThresholds.BacklogError) yield return new HealthIssue("error", $"{name}: {undelivered.Value.ToString("N0", CultureInfo.InvariantCulture)} commands are waiting to be delivered.");
            else if (undelivered >= ReplicationThresholds.BacklogWarning) yield return new HealthIssue("warning", $"{name}: {undelivered.Value.ToString("N0", CultureInfo.InvariantCulture)} commands are waiting to be delivered.");

            // The canary check only means something while the canary job keeps writing at the publisher.
            if (canaryPublisherAgeSeconds >= ReplicationThresholds.CanaryJobStoppedSeconds)
                yield return new HealthIssue("warning", $"{name}: the canary row at the publisher is {Seconds(canaryPublisherAgeSeconds.Value * 1000)} old, so the canary job has stopped and the end-to-end check cannot be trusted.");
            else if (canarySubscriberAgeSeconds >= ReplicationThresholds.CanaryErrorSeconds)
                yield return new HealthIssue("error", $"{name}: the subscriber's newest canary row is {Seconds(canarySubscriberAgeSeconds.Value * 1000)} old. The replica is stale.");
            else if (canarySubscriberAgeSeconds >= ReplicationThresholds.CanaryWarningSeconds)
                yield return new HealthIssue("warning", $"{name}: the subscriber's newest canary row is {Seconds(canarySubscriberAgeSeconds.Value * 1000)} old.");
        }

        private static string Seconds(long ms) => ms < 2 * Durations.MinuteMs
            ? $"{ms / 1000} s"
            : $"{ms / Durations.MinuteMs} min";
    }

    /// <summary>
    /// Transactional replication on the selected database's server, read from its distribution database:
    /// the Log Reader and Distribution agents (running or not, last message, last error), latency, commands
    /// waiting to be delivered, recent errors, and the canary table where there is one. Everything is a SELECT
    /// on the distribution tables, msdb and the canary table; nothing is changed and no agent is started or stopped.
    /// </summary>
    public sealed class ReplicationService
    {
        private readonly Db _db;
        private readonly TargetRegistry _targets;
        private readonly ConcurrentDictionary<string, (long At, object Data)> _cache = new();

        /// <summary>Creates the service.</summary>
        public ReplicationService(Db db, TargetRegistry targets)
        {
            _db = db;
            _targets = targets;
        }

        private static string? Trimmed(object? value) => (value as string)?.Trim();

        private static long? Whole(object? value) => value is null ? null : (long)Math.Round(Convert.ToDouble(value, CultureInfo.InvariantCulture));

        /// <summary>The newest history row of an agent, its newest real message and its newest error.</summary>
        private static string AgentHistory(string historyTable, string latency) =>
            $@"OUTER APPLY (SELECT TOP (1) h.runstatus, h.time, h.delivered_commands, h.delivery_rate
                            FROM {historyTable} h WHERE h.agent_id = a.id ORDER BY h.time DESC) h
               OUTER APPLY (SELECT TOP (1) {latency} AS latency
                            FROM {historyTable} h WHERE h.agent_id = a.id AND {latency} > 0 ORDER BY h.time DESC) l
               OUTER APPLY (SELECT TOP (1) LEFT(h.comments, {SqlLimits.ReplicationMessageLength}) AS comments, h.time
                            FROM {historyTable} h
                            WHERE h.agent_id = a.id AND h.comments NOT LIKE '{ReplicationNames.StatsCommentPrefix}%' ORDER BY h.time DESC) m
               OUTER APPLY (SELECT TOP (1) h.error_id, h.time
                            FROM {historyTable} h WHERE h.agent_id = a.id AND h.error_id <> 0 ORDER BY h.time DESC) e";

        private const string AgentColumns =
            @"CONVERT(varchar(36), CONVERT(uniqueidentifier, a.job_id)) AS jobId,
              h.runstatus AS runStatus, h.time AS lastAt, h.delivered_commands AS deliveredCommands, h.delivery_rate AS rate,
              l.latency AS latencyMs, m.comments AS lastMessage, m.time AS lastMessageAt, e.error_id AS lastErrorId, e.time AS lastErrorAt";

        /// <summary>Replication health of the current server (cached a few seconds per server).</summary>
        public async Task<object> OverviewAsync(bool force, CancellationToken signal)
        {
            var server = _targets.Current.Server;
            if (!force && _cache.TryGetValue(server, out var cached) && Js.NowMs() - cached.At < CacheTimes.ReplicationMs) return cached.Data;

            object result;
            try
            {
                result = await ReadAsync(server, signal);
            }
            catch (Exception err) when (err is not CancelledError)
            {
                // Not cached: the next look tries again.
                return Unavailable(server, false, err.Message);
            }
            _cache[server] = (Js.NowMs(), result);
            return result;
        }

        private static object Unavailable(string server, bool noDistributor, string reason) => new
        {
            server,
            available = false,
            noDistributor,
            reason,
            health = "ok",
            issues = Array.Empty<object>(),
            links = Array.Empty<object>(),
            errors = Array.Empty<object>(),
        };

        private async Task<object> ReadAsync(string server, CancellationToken signal)
        {
            var master = new QueryOptions { Pool = PoolName.Master, Dirty = true, Signal = signal };
            var found = await _db.ReadQueryAsync(
                @"SELECT d.name, @@SERVERNAME AS serverName, GETDATE() AS now
                  FROM (SELECT 1 AS one) x LEFT JOIN sys.databases d ON d.is_distributor = 1 AND d.state = 0",
                master);
            var now = (DateTime)found[0]["now"]!;
            var localName = found[0]["serverName"] as string ?? server;
            if (found[0]["name"] is not string distributionDb)
                return Unavailable(server, true, "This server has no distribution database, so it does not publish with transactional replication.");

            var d = Db.Q(distributionDb);
            var distributionHistory = $"{d}.dbo.MSdistribution_history";
            var logReaderHistory = $"{d}.dbo.MSlogreader_history";
            var trendFrom = $"DATEADD(HOUR, -{SqlLimits.ReplicationTrendHours}, GETDATE())";
            var bucket = $"DATEADD(MINUTE, DATEDIFF(MINUTE, 0, h.time) / {SqlLimits.ReplicationTrendBucketMinutes} * {SqlLimits.ReplicationTrendBucketMinutes}, 0)";

            var distributionTask = _db.ReadQueryAsync(
                $@"SELECT a.id, a.name, a.publisher_db AS publisherDb, a.publication, a.subscriber_db AS subscriberDb, a.subscriber_name AS subscriberName,
                          CASE WHEN DB_ID(a.subscriber_db) IS NOT NULL THEN 1 ELSE 0 END AS subscriberDbIsHere,
                          a.subscription_type AS subscriptionType, {AgentColumns}
                   FROM {d}.dbo.MSdistribution_agents a
                   {AgentHistory(distributionHistory, "h.current_delivery_latency")}
                   WHERE a.subscriber_db <> '{ReplicationNames.VirtualSubscriber}'
                   ORDER BY a.publisher_db, a.subscriber_db",
                master);
            var logReaderTask = _db.ReadQueryAsync(
                $@"SELECT a.id, a.name, a.publisher_db AS publisherDb, {AgentColumns}
                   FROM {d}.dbo.MSlogreader_agents a
                   {AgentHistory(logReaderHistory, "h.delivery_latency")}",
                master);
            var backlogTask = _db.ReadQueryAsync(
                $@"SELECT s.agent_id AS agentId, SUM(CONVERT(bigint, s.UndelivCmdsInDistDB)) AS undelivered, SUM(CONVERT(bigint, s.DelivCmdsInDistDB)) AS delivered
                   FROM {d}.dbo.MSdistribution_status s GROUP BY s.agent_id",
                master);
            var articlesTask = _db.ReadQueryAsync(
                $@"SELECT s.agent_id AS agentId, COUNT(*) AS articles FROM {d}.dbo.MSsubscriptions s
                   WHERE s.subscriber_db <> '{ReplicationNames.VirtualSubscriber}' GROUP BY s.agent_id",
                master);
            var distributionTrendTask = _db.ReadQueryAsync(
                $@"SELECT h.agent_id AS agentId, {bucket} AS at, COALESCE(AVG(CONVERT(bigint, NULLIF(h.current_delivery_latency, 0))), AVG(CONVERT(bigint, NULLIF(h.delivery_latency, 0)))) AS ms,
                          MAX(h.delivered_commands) - MIN(h.delivered_commands) AS commands
                   FROM {distributionHistory} h WHERE h.time >= {trendFrom}
                   GROUP BY h.agent_id, {bucket}",
                master);
            var logReaderTrendTask = _db.ReadQueryAsync(
                $@"SELECT h.agent_id AS agentId, {bucket} AS at, AVG(CONVERT(bigint, NULLIF(h.delivery_latency, 0))) AS ms
                   FROM {logReaderHistory} h WHERE h.time >= {trendFrom}
                   GROUP BY h.agent_id, {bucket}",
                master);
            var errorsTask = _db.ReadQueryAsync(
                $@"SELECT TOP ({SqlLimits.ReplicationErrorLines}) e.id, e.time, e.source_name AS source, e.error_code AS code,
                          LEFT(e.error_text, {SqlLimits.ReplicationMessageLength}) AS text
                   FROM {d}.dbo.MSrepl_errors e ORDER BY e.time DESC, e.id DESC",
                master);
            var errorCountsTask = _db.ReadQueryAsync(
                $@"SELECT COUNT(DISTINCT CASE WHEN e.time >= DATEADD(HOUR, -{ReplicationThresholds.RecentErrorHours}, GETDATE()) THEN e.id END) AS recent,
                          COUNT(DISTINCT CASE WHEN e.time >= DATEADD(HOUR, -24, GETDATE()) THEN e.id END) AS day,
                          COUNT(DISTINCT e.id) AS week
                   FROM {d}.dbo.MSrepl_errors e WHERE e.time >= DATEADD(DAY, -7, GETDATE())",
                master);
            await Task.WhenAll(distributionTask, logReaderTask, backlogTask, articlesTask, distributionTrendTask, logReaderTrendTask, errorsTask, errorCountsTask);

            // Whether each agent's SQL Agent job is running: needs SELECT on msdb.dbo.sysjobactivity. Without it, running is unknown.
            var jobs = new Dictionary<string, Row>(StringComparer.OrdinalIgnoreCase);
            var jobsRead = false;
            try
            {
                var activity = await _db.ReadQueryAsync(
                    @"SELECT CONVERT(varchar(36), j.job_id) AS jobId, j.name, j.enabled, a.start_execution_date AS startedAt, a.stop_execution_date AS stoppedAt
                      FROM msdb.dbo.sysjobs j
                      JOIN msdb.dbo.syscategories c ON c.category_id = j.category_id AND c.name IN ('REPL-LogReader', 'REPL-Distribution')
                      LEFT JOIN msdb.dbo.sysjobactivity a ON a.job_id = j.job_id
                           AND a.session_id = (SELECT MAX(session_id) FROM msdb.dbo.sysjobactivity)",
                    new QueryOptions { Pool = PoolName.Msdb, Dirty = true, Signal = signal });
                foreach (var j in activity) jobs[(string)j["jobId"]!] = j;
                jobsRead = true;
            }
            catch (Exception err) when (err is not CancelledError)
            {
                /* no access to msdb job tables */
            }

            // Errors: SQL Server writes one error as several lines with the same id and time.
            var errorEvents = errorsTask.Result
                .GroupBy(r => (Id: Js.ToLong(r["id"]), At: (DateTime)r["time"]!))
                .Select(g => new
                {
                    id = g.Key.Id,
                    at = g.Key.At,
                    source = g.Select(r => Trimmed(r["source"])).FirstOrDefault(s => !string.IsNullOrEmpty(s)),
                    lines = g.Select(r => new { code = Trimmed(r["code"]), text = Trimmed(r["text"]) })
                        .Where(l => !string.IsNullOrEmpty(l.text))
                        .ToList(),
                })
                .ToList();
            var errorText = errorEvents
                .GroupBy(e => e.id)
                .ToDictionary(g => g.Key, g => string.Join(" · ", g.First().lines.Select(l => string.IsNullOrEmpty(l.code) ? l.text : $"{l.text} (error {l.code})")));

            // An agent's last error may be older than the newest lines read above.
            var agentRows = distributionTask.Result.Concat(logReaderTask.Result).ToList();
            var missing = agentRows.Select(a => Js.ToNullableLong(a["lastErrorId"])).Where(id => id is long v && v != 0 && !errorText.ContainsKey(v)).Select(id => id!.Value).Distinct().ToList();
            if (missing.Count > 0)
            {
                var more = await _db.ReadQueryAsync(
                    $@"SELECT e.id, e.error_code AS code, LEFT(e.error_text, {SqlLimits.ReplicationMessageLength}) AS text
                       FROM {d}.dbo.MSrepl_errors e WHERE e.id IN ({string.Join(", ", missing)})",
                    master);
                foreach (var g in more.GroupBy(r => Js.ToLong(r["id"])))
                    errorText[g.Key] = string.Join(" · ", g.Select(r => string.IsNullOrEmpty(Trimmed(r["code"])) ? Trimmed(r["text"]) : $"{Trimmed(r["text"])} (error {Trimmed(r["code"])})"));
            }

            var issues = new List<HealthIssue>();

            object AgentOf(Row a, string label)
            {
                var jobId = a["jobId"] as string;
                Row? job = null;
                if (jobId != null) jobs.TryGetValue(jobId, out job);
                bool? running = !jobsRead || job is null ? null : job["startedAt"] != null && job["stoppedAt"] == null;
                var runStatus = Js.ToNullableLong(a["runStatus"]);
                var lastAt = a["lastAt"] as DateTime?;
                var lastErrorId = Js.ToNullableLong(a["lastErrorId"]);
                issues.AddRange(ReplicationHealth.Agent($"{label} ({a["name"]})", running, runStatus, lastAt, now));
                return new
                {
                    id = Js.ToLong(a["id"]),
                    name = a["name"],
                    jobName = job?["name"],
                    jobEnabled = job is null ? (bool?)null : Js.Truthy(job["enabled"]),
                    running,
                    runningSince = running == true ? Serialize.Value(job!["startedAt"]) : null,
                    stoppedAt = running == false ? Serialize.Value(job!["stoppedAt"]) : null,
                    runStatus,
                    status = running == false ? "stopped" : ReplicationHealth.RunStatus(runStatus),
                    lastAt = Serialize.Value(lastAt),
                    latencyMs = Whole(a["latencyMs"]),
                    deliveredCommands = Js.ToNullableLong(a["deliveredCommands"]),
                    ratePerSecond = a["rate"] is null ? (double?)null : Math.Round(Convert.ToDouble(a["rate"], CultureInfo.InvariantCulture), 1),
                    lastMessage = Trimmed(a["lastMessage"]),
                    lastMessageAt = Serialize.Value(a["lastMessageAt"]),
                    lastErrorAt = lastErrorId is long ? Serialize.Value(a["lastErrorAt"]) : null,
                    lastError = lastErrorId is long id && errorText.TryGetValue(id, out var text) ? text : null,
                };
            }

            // One Log Reader per published database, shared by all of its subscriptions: report its problems once.
            var logReaders = new Dictionary<string, (object Agent, long? LatencyMs, long Id)>(StringComparer.OrdinalIgnoreCase);
            foreach (var a in logReaderTask.Result)
                logReaders[(string)a["publisherDb"]!] = (AgentOf(a, "Log Reader agent"), Whole(a["latencyMs"]), Js.ToLong(a["id"]));

            var backlog = backlogTask.Result.ToDictionary(r => Js.ToLong(r["agentId"]));
            var articles = articlesTask.Result.ToDictionary(r => Js.ToLong(r["agentId"]), r => Js.ToLong(r["articles"]));
            var distributionTrend = distributionTrendTask.Result.ToLookup(r => Js.ToLong(r["agentId"]));
            var logReaderTrend = logReaderTrendTask.Result.ToLookup(r => Js.ToLong(r["agentId"]));

            var links = new List<object>();
            foreach (var a in distributionTask.Result)
            {
                var id = Js.ToLong(a["id"]);
                var publisherDb = (string)a["publisherDb"]!;
                var subscriberDb = (string)a["subscriberDb"]!;
                // A subscription to a database on this same server has no subscriber name of its own.
                var subscriberName = Trimmed(a["subscriberName"]);
                var isLocal = Js.Truthy(a["subscriberDbIsHere"]) && (string.IsNullOrEmpty(subscriberName) || string.Equals(subscriberName, localName, StringComparison.OrdinalIgnoreCase));
                var subscriber = string.IsNullOrEmpty(subscriberName) ? (isLocal ? localName : null) : subscriberName;
                var name = $"{publisherDb} → {subscriberDb}";
                var distribution = AgentOf(a, "Distribution agent");
                logReaders.TryGetValue(publisherDb, out var reader);
                var distributionMs = Whole(a["latencyMs"]);
                long? latencyMs = reader.LatencyMs is null && distributionMs is null ? null : (reader.LatencyMs ?? 0) + (distributionMs ?? 0);
                backlog.TryGetValue(id, out var waiting);
                var undelivered = waiting is null ? (long?)null : Js.ToLong(waiting["undelivered"]);

                // The canary table can only be compared when the subscriber database is on this same server.
                object? canary = null;
                long? subscriberAge = null, publisherAge = null;
                if (isLocal)
                {
                    var c = await CanaryAsync(publisherDb, subscriberDb, signal);
                    if (c != null)
                    {
                        publisherAge = c.Value.PublisherAt is DateTime p ? (long)(now - p).TotalSeconds : null;
                        subscriberAge = c.Value.SubscriberAt is DateTime s ? (long)(now - s).TotalSeconds : null;
                        canary = new
                        {
                            table = c.Value.Table,
                            publisherAt = Serialize.Value(c.Value.PublisherAt),
                            subscriberAt = Serialize.Value(c.Value.SubscriberAt),
                            publisherAgeSeconds = publisherAge,
                            subscriberAgeSeconds = subscriberAge,
                            behindSeconds = c.Value.PublisherAt is DateTime pa && c.Value.SubscriberAt is DateTime sa ? (long?)Math.Max(0, (long)(pa - sa).TotalSeconds) : null,
                        };
                    }
                }
                issues.AddRange(ReplicationHealth.Link(name, latencyMs, undelivered, subscriberAge, publisherAge));

                var readerPoints = reader.Agent is null ? new Dictionary<DateTime, long?>() : logReaderTrend[reader.Id].ToDictionary(r => (DateTime)r["at"]!, r => Js.ToNullableLong(r["ms"]));
                // The Distribution agent measures its latency only when it delivers something. A period without a delivery
                // shows the agent's own running average, or failing that the last measurement.
                long? lastDistributionMs = null;
                var trend = distributionTrend[id]
                    .Select(r => (At: (DateTime)r["at"]!, Ms: Js.ToNullableLong(r["ms"]), Commands: Math.Max(0, Js.ToLong(r["commands"]))))
                    .Concat(readerPoints.Keys.Select(at => (At: at, Ms: (long?)null, Commands: 0L)))
                    .GroupBy(p => p.At)
                    .OrderBy(g => g.Key)
                    .Select(g =>
                    {
                        readerPoints.TryGetValue(g.Key, out var readerMs);
                        var distMs = g.Select(p => p.Ms).FirstOrDefault(ms => ms != null) ?? lastDistributionMs;
                        lastDistributionMs = distMs;
                        return new
                        {
                            at = Serialize.FormatDate(g.Key),
                            logReaderMs = readerMs,
                            distributionMs = distMs,
                            totalMs = readerMs is null && distMs is null ? (long?)null : (readerMs ?? 0) + (distMs ?? 0),
                            commands = g.Max(p => p.Commands),
                        };
                    })
                    .ToList();

                links.Add(new
                {
                    id,
                    name,
                    publisherDb,
                    publication = a["publication"],
                    subscriber,
                    subscriberDb,
                    subscriptionType = Js.ToLong(a["subscriptionType"]) == 0 ? "push" : "pull",
                    articles = articles.TryGetValue(id, out var n) ? n : (long?)null,
                    latencyMs,
                    undelivered,
                    deliveredInStore = waiting is null ? (long?)null : Js.ToLong(waiting["delivered"]),
                    logReader = reader.Agent,
                    distribution,
                    canary,
                    trend,
                });
            }

            var counts = errorCountsTask.Result[0];
            var recentErrors = Js.ToLong(counts["recent"]);
            if (recentErrors > 0)
                issues.Add(new HealthIssue("warning", $"{recentErrors} replication error(s) in the last {(ReplicationThresholds.RecentErrorHours == 1 ? "hour" : ReplicationThresholds.RecentErrorHours + " hours")}."));
            if (!jobsRead)
                issues.Add(new HealthIssue("info", "Whether the agent jobs are running could not be read from msdb (no access to sysjobactivity). The other figures are still correct."));

            return new
            {
                server,
                available = true,
                noDistributor = false,
                reason = (string?)null,
                distributionDb,
                checkedAt = Serialize.FormatDate(now),
                health = ReplicationHealth.Worst(issues),
                issues = issues.Select(i => new { severity = i.Severity, text = i.Text }).ToList(),
                links,
                errorsLastHour = recentErrors,
                errors24h = Js.ToLong(counts["day"]),
                errors7d = Js.ToLong(counts["week"]),
                errors = errorEvents.Take(Limits.ReplicationErrors).Select(e => new { e.id, at = Serialize.FormatDate(e.at), e.source, e.lines }).ToList(),
                trendHours = SqlLimits.ReplicationTrendHours,
                thresholds = new
                {
                    latencyWarningMs = ReplicationThresholds.LatencyWarningMs,
                    latencyErrorMs = ReplicationThresholds.LatencyErrorMs,
                    backlogWarning = ReplicationThresholds.BacklogWarning,
                    backlogError = ReplicationThresholds.BacklogError,
                },
            };
        }

        /// <summary>
        /// The newest row of the canary table (a job inserts the current time every minute at the publisher) on both
        /// sides, or null when the databases have no such table. The gap is the true end-to-end delay.
        /// </summary>
        private async Task<(string Table, DateTime? PublisherAt, DateTime? SubscriberAt)?> CanaryAsync(string publisherDb, string subscriberDb, CancellationToken signal)
        {
            var table = ReplicationNames.CanaryTablePrefix + publisherDb;
            var publisher = $"{Db.Q(publisherDb)}.dbo.{Db.Q(table)}";
            var subscriber = $"{Db.Q(subscriberDb)}.dbo.{Db.Q(table)}";
            try
            {
                var exists = await _db.ReadQueryAsync(
                    "SELECT OBJECT_ID(@publisher, 'U') AS publisher, OBJECT_ID(@subscriber, 'U') AS subscriber",
                    new QueryOptions
                    {
                        Pool = PoolName.Master,
                        Signal = signal,
                        Params = new[] { P.NVarChar("publisher", 600, publisher), P.NVarChar("subscriber", 600, subscriber) },
                    });
                if (exists[0]["publisher"] is null || exists[0]["subscriber"] is null) return null;
                var rows = await _db.ReadQueryAsync(
                    $"SELECT (SELECT MAX([DATE]) FROM {publisher}) AS publisherAt, (SELECT MAX([DATE]) FROM {subscriber}) AS subscriberAt",
                    new QueryOptions { Pool = PoolName.Master, Dirty = true, Signal = signal });
                return (table, rows[0]["publisherAt"] as DateTime?, rows[0]["subscriberAt"] as DateTime?);
            }
            catch (Exception err) when (err is not CancelledError)
            {
                return null;
            }
        }
    }
}
