using System.Globalization;
using API.Configuration;
using API.Infrastructure;
using API.Models;

namespace API.Services
{
    /// <summary>One finished run of one SQL Agent job step, from msdb.dbo.sysjobhistory.</summary>
    public sealed record JobStepRun(string Job, long Step, long Status, DateTime Start, long Seconds, string? Message);

    /// <summary>A session SQL Server chose as a deadlock victim.</summary>
    public sealed record DeadlockVictim(long SessionId, DateTime At, string? Objects);

    /// <summary>What is known about how a sampled statement ended.</summary>
    public sealed record Outcome(string Key, string Label, string Detail);

    /// <summary>
    /// How a sampled statement ended, as far as SQL Server recorded it. SQL Server keeps no success / failure
    /// per statement, so the result comes from the few places that do record an ending: the outcome of the SQL
    /// Agent job step it ran in, and the deadlock reports. Anything else is "not recorded", never a guess.
    /// </summary>
    public static class Outcomes
    {
        /// <summary>Seen in the newest sample: still executing.</summary>
        public const string Running = "running";

        /// <summary>The job step it ran in succeeded.</summary>
        public const string Ok = "ok";

        /// <summary>Deadlock victim, or the job step it ran in failed.</summary>
        public const string Failed = "failed";

        /// <summary>The job step it ran in was retried or cancelled.</summary>
        public const string Warning = "warning";

        /// <summary>It ended, and SQL Server kept no record of how.</summary>
        public const string Unknown = "unknown";

        /// <summary>The values the Result filter accepts.</summary>
        public static readonly string[] FilterKeys = { Failed, Warning, Ok, Unknown };

        private const string StepMarker = " · step ";

        /// <summary>How the history names an Agent job step ("Job name · step 3").</summary>
        public static string JobName(string job, long step) => $"{job}{StepMarker}{step.ToString(CultureInfo.InvariantCulture)}";

        /// <summary>"Job name · step 3" split into name and step.</summary>
        public static (string Job, long Step)? JobStep(string? jobName)
        {
            if (string.IsNullOrEmpty(jobName)) return null;
            var at = jobName.LastIndexOf(StepMarker, StringComparison.Ordinal);
            if (at <= 0) return null;
            return long.TryParse(jobName.AsSpan(at + StepMarker.Length), NumberStyles.None, CultureInfo.InvariantCulture, out var step)
                ? (jobName.Substring(0, at), step)
                : null;
        }

        /// <summary>A history time ("yyyy-MM-dd HH:mm:ss.fff", the SQL Server's local time).</summary>
        public static DateTime? Time(object? value) =>
            value is string s && DateTime.TryParse(s, CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

        /// <summary>The outcome a finished job step run gives to the statements seen inside it.</summary>
        public static Outcome ForRun(JobStepRun run)
        {
            var when = $"The job step this ran in started {Serialize.FormatDate(run.Start).Substring(0, 19)} and took {run.Seconds.ToString(CultureInfo.InvariantCulture)} s.";
            var message = string.IsNullOrWhiteSpace(run.Message) ? "" : " Agent message: " + run.Message.Trim();
            return run.Status switch
            {
                1 => new Outcome(Ok, "Job step succeeded", when + " The step finished without an error, so this statement did too."),
                0 => new Outcome(Failed, "Job step failed", when + " The step failed. This statement is one of those seen in it, not necessarily the one that failed; the message names the error." + message),
                2 => new Outcome(Warning, "Job step retried", when + " The step failed and Agent retried it." + message),
                3 => new Outcome(Warning, "Job step cancelled", when + " The step was cancelled." + message),
                _ => new Outcome(Warning, "Job step ended", when + " Agent recorded an outcome this page does not know (" + run.Status.ToString(CultureInfo.InvariantCulture) + ")." + message),
            };
        }

        /// <summary>The outcome of a request whose session was a deadlock victim.</summary>
        public static Outcome ForVictim(DeadlockVictim victim) => new(
            Failed,
            "Deadlock victim",
            $"SQL Server chose this session as the deadlock victim at {Serialize.FormatDate(victim.At)} and rolled its transaction back."
            + (string.IsNullOrEmpty(victim.Objects) ? "" : $" Objects involved: {victim.Objects}."));

        /// <summary>
        /// What to show for a row with no recorded outcome: still running (seen in the newest sample), or not recorded.
        /// <paramref name="lastPoll"/> is when the sampler last looked at that server.
        /// </summary>
        public static Outcome Unrecorded(Row row, DateTime? lastPoll)
        {
            var lastSeen = Time(row.GetValueOrDefault("lastSeen"));
            if (row.GetValueOrDefault("capture") as string == "running" && lastPoll is { } poll && lastSeen >= poll.AddSeconds(-1))
                return new Outcome(Running, "Running", "Still executing when the server was last sampled.");

            if (JobStep(row.GetValueOrDefault("jobName") as string) != null)
            {
                return new Outcome(
                    Unknown,
                    "Not recorded",
                    "This ran in a SQL Agent job step, but no finished run of that step was recorded for this time: the step has not finished yet, or it ran before results were being saved and Agent has since deleted that history.");
            }

            return new Outcome(
                Unknown,
                "Not recorded",
                "The statement ended, but SQL Server keeps no record of whether a statement succeeded or failed. A failure would show on the Errors page only if the application logged it.");
        }
    }

    /// <summary>
    /// Saves how sampled statements ended onto their history rows, for the servers in HISTORY_SERVERS. SQL Agent
    /// keeps only its newest 1,000 history rows (100 per job), often less than an hour on a busy server, so the
    /// outcome of each job step is copied onto the rows as soon as Agent reports it. Deadlock victims are marked
    /// the same way. Reads msdb and the system_health files; writes only to the local history file.
    /// </summary>
    public sealed class OutcomeRecorder
    {
        private const int PollMs = 20_000;
        private const int DeadlockEveryMs = 5 * 60_000;

        private readonly Db _db;
        private readonly MonitorConfig _config;
        private readonly HistoryStore _store;
        private readonly Sampler _sampler;
        private readonly SqlActivityService _activity;
        private readonly TargetRegistry _targets;
        private readonly ILogger<OutcomeRecorder> _logger;

        /// <summary>Creates the recorder.</summary>
        public OutcomeRecorder(Db db, MonitorConfig config, HistoryStore store, Sampler sampler, SqlActivityService activity, TargetRegistry targets, ILogger<OutcomeRecorder> logger)
        {
            _db = db;
            _config = config;
            _store = store;
            _sampler = sampler;
            _activity = activity;
            _targets = targets;
            _logger = logger;
        }

        /// <summary>
        /// Fills in outcome, outcomeLabel and outcomeDetail on rows read from the history: the saved outcome, or
        /// "running" / "not recorded" when none was saved.
        /// </summary>
        public void Finish(string server, List<Row> rows)
        {
            var lastPoll = Outcomes.Time(_sampler.LastPollAt(server));
            foreach (var row in rows)
            {
                if (row.GetValueOrDefault("outcome") is string)
                {
                    if (Js.ToLong(row.GetValueOrDefault("samples")) > 1 && row.GetValueOrDefault("capture") as string == "last")
                        row["outcomeDetail"] = $"{row["outcomeDetail"]} This row stands for {row["samples"]} runs in the hour: the worst result among them is shown.";
                    continue;
                }
                var o = Outcomes.Unrecorded(row, lastPoll);
                row["outcome"] = o.Key;
                row["outcomeLabel"] = o.Label;
                row["outcomeDetail"] = o.Detail;
            }
        }

        /// <summary>Applies the job step runs Agent has finished since the last look. Returns how many rows were changed.</summary>
        private async Task<int> ApplyJobRunsAsync(string server, CancellationToken stop)
        {
            var head = (await _db.ReadQueryAsync(
                "SELECT MAX(h.instance_id) AS maxId, SYSDATETIME() AS now FROM msdb.dbo.sysjobhistory h",
                new QueryOptions { Pool = PoolName.Msdb, Server = server, Dirty = true, Signal = stop })).First();
            if (head["maxId"] is null || head["now"] is not DateTime now) return 0;

            var after = _store.GetJobOutcomePosition(server) ?? 0;
            // msdb was rebuilt or its history cleared: start again from what it has.
            if (Js.ToLong(head["maxId"]) < after) after = 0;

            var rows = await _db.ReadQueryAsync(
                $@"SELECT TOP (5000) h.instance_id AS id, j.name AS job, h.step_id AS step, h.run_status AS status, {ErrorSource.AgentTime} AS at,
                          (h.run_duration / 10000 * 3600 + h.run_duration / 100 % 100 * 60 + h.run_duration % 100) AS seconds,
                          LEFT(h.message, 1000) AS message
                   FROM msdb.dbo.sysjobhistory h
                   JOIN msdb.dbo.sysjobs j ON j.job_id = h.job_id
                   WHERE h.step_id > 0 AND h.run_status <> 4 AND h.instance_id > @after
                   ORDER BY h.instance_id",
                new QueryOptions { Pool = PoolName.Msdb, Server = server, Dirty = true, Signal = stop, Params = new[] { P.BigInt("after", after) } });

            // run_status 4 is a step still in progress (replication and CDC agents log those): it has no outcome yet.
            // A quick statement is saved by the sampler a poll or two after it ended: leave runs that fresh for the next look.
            var settled = now.AddMilliseconds(-(2 * _config.History.SampleMs + 10_000));
            var runs = new List<JobStepRun>();
            long position = after;
            foreach (var r in rows)
            {
                if (r["at"] is not DateTime start || r["job"] is not string job) continue;
                var seconds = Js.ToLong(r["seconds"]);
                if (start.AddSeconds(seconds) > settled) break;
                runs.Add(new JobStepRun(job, Js.ToLong(r["step"]), Js.ToLong(r["status"]), start, seconds, r["message"] as string));
                position = Js.ToLong(r["id"]);
            }
            if (position == after) return 0;
            var changed = _store.ApplyJobOutcomes(server, runs);
            _store.SetJobOutcomePosition(server, position);
            return changed;
        }

        /// <summary>Marks the victims of the deadlocks SQL Server still has a report of.</summary>
        private async Task<int> ApplyDeadlocksAsync(string server, CancellationToken stop)
        {
            // The deadlock reader works on "the current database": any database of this server will do.
            var known = _targets.Known.FirstOrDefault(k => string.Equals(k.Server, server, StringComparison.OrdinalIgnoreCase));
            if (known is null) return 0;
            _targets.Enter(Target.Make(known.Server, known.Database));
            var changed = 0;
            foreach (var victim in await _activity.DeadlockVictimsAsync(stop)) changed += _store.ApplyDeadlockVictim(server, victim, _config.History.SampleMs);
            return changed;
        }

        private async Task LoopAsync(string server, CancellationToken stop)
        {
            string? lastError = null;
            long nextDeadlockMs = 0;
            while (!stop.IsCancellationRequested)
            {
                try
                {
                    await ApplyJobRunsAsync(server, stop);
                    if (Js.NowMs() >= nextDeadlockMs)
                    {
                        nextDeadlockMs = Js.NowMs() + DeadlockEveryMs;
                        await ApplyDeadlocksAsync(server, stop);
                    }
                    lastError = null;
                }
                catch (Exception err) when (!stop.IsCancellationRequested)
                {
                    // Reported once per distinct message; the statements simply stay "not recorded" meanwhile.
                    if (lastError != err.Message) _logger.LogError("[outcomes] {Server}: {Message}", server, err.Message);
                    lastError = err.Message;
                }
                catch (Exception)
                {
                    return;
                }
                try
                {
                    await Task.Delay(lastError != null ? 60_000 : PollMs, stop);
                }
                catch (OperationCanceledException)
                {
                    return;
                }
            }
        }

        /// <summary>Starts recording outcomes for every server in HISTORY_SERVERS; returns the running loops.</summary>
        public List<Task> Start(CancellationToken stop) =>
            _config.History.Servers.Select(server => Task.Run(() => LoopAsync(server, stop), CancellationToken.None)).ToList();
    }
}
