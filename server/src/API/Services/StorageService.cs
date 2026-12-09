using System.Collections.Concurrent;
using System.Globalization;
using API.Infrastructure;

namespace API.Services
{
    /// <summary>The arithmetic behind the growth trend. Kept apart from the SQL so it can be tested.</summary>
    public static class StorageMath
    {
        /// <summary>
        /// Growth in MB per day as the least-squares line through (day, size) points, or null when there are too
        /// few points or they cover too short a time to say.
        /// </summary>
        public static double? GrowthPerDay(IReadOnlyList<(DateTime Day, double Mb)> points)
        {
            if (points.Count < StorageThresholds.TrendMinimumPoints) return null;
            var first = points.Min(p => p.Day);
            if ((points.Max(p => p.Day) - first).TotalDays < StorageThresholds.TrendMinimumSpanDays) return null;
            var xs = points.Select(p => (p.Day - first).TotalDays).ToList();
            var meanX = xs.Average();
            var meanY = points.Average(p => p.Mb);
            double top = 0, bottom = 0;
            for (var i = 0; i < points.Count; i++)
            {
                top += (xs[i] - meanX) * (points[i].Mb - meanY);
                bottom += (xs[i] - meanX) * (xs[i] - meanX);
            }
            return bottom == 0 ? null : top / bottom;
        }

        /// <summary>Whole days until <paramref name="roomMb"/> is used up at <paramref name="growthMbPerDay"/>, or null when it is not growing.</summary>
        public static long? DaysUntilFull(double roomMb, double? growthMbPerDay)
        {
            if (growthMbPerDay is not double g || g < StorageThresholds.TrendFlatMbPerDay) return null;
            var days = (long)Math.Floor(Math.Max(0, roomMb) / g);
            return days > StorageThresholds.DaysUntilFullHorizon ? null : days;
        }

        /// <summary>How much a file grows the next time it fills, in MB (0 = it does not grow by itself).</summary>
        public static long NextGrowthMb(long sizeMb, long growth, bool percent) => percent ? sizeMb * growth / 100 : growth * 8 / 1024;
    }

    /// <summary>
    /// Disk and file space of the selected database's server: volumes with free space, every data and log file,
    /// space used inside each database, TempDB, file growth events and a growth trend with days until full.
    /// Read from sys.master_files, sys.dm_os_volume_stats, performance counters, the default trace and the backup
    /// history in msdb. Nothing is changed; no file is grown or shrunk.
    /// </summary>
    public sealed class StorageService
    {
        private readonly Db _db;
        private readonly TargetRegistry _targets;
        private readonly ConcurrentDictionary<string, (long At, object Data)> _cache = new();
        private readonly ConcurrentDictionary<string, (long At, Dictionary<string, long> Data)> _used = new();
        private readonly ConcurrentDictionary<string, (long At, List<Row>? Rows, string? Reason)> _growth = new();
        private readonly ConcurrentDictionary<string, (long At, List<Row>? Rows, string? Reason)> _traceStart = new();
        private readonly ConcurrentDictionary<string, (long At, List<Row>? Rows, string? Reason)> _backups = new();

        /// <summary>Creates the service.</summary>
        public StorageService(Db db, TargetRegistry targets)
        {
            _db = db;
            _targets = targets;
        }

        private static double Number(object? value) => value is null ? 0 : Convert.ToDouble(value, CultureInfo.InvariantCulture);

        private static double Round1(double v) => Math.Round(v, 1);

        /// <summary>Disk and file space of the current server (cached per server; the slower parts for longer).</summary>
        public async Task<object> OverviewAsync(bool force, CancellationToken signal)
        {
            var server = _targets.Current.Server;
            if (!force && _cache.TryGetValue(server, out var cached) && Js.NowMs() - cached.At < CacheTimes.StorageMs) return cached.Data;

            object result;
            try
            {
                result = await ReadAsync(server, force, signal);
            }
            catch (Exception err) when (err is not CancelledError)
            {
                return new { server, available = false, reason = err.Message };
            }
            _cache[server] = (Js.NowMs(), result);
            return result;
        }

        /// <summary>Megabytes allocated inside each online database (data, not log). One small read per database.</summary>
        private async Task<Dictionary<string, long>> UsedAsync(string server, IEnumerable<string> databases, bool force, CancellationToken signal)
        {
            if (!force && _used.TryGetValue(server, out var cached) && Js.NowMs() - cached.At < CacheTimes.StorageUsedMs) return cached.Data;
            var used = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            foreach (var name in databases)
            {
                try
                {
                    var rows = await _db.ReadQueryAsync(
                        $"SELECT SUM(CONVERT(bigint, a.total_pages)) / 128 AS usedMb FROM {Db.Q(name)}.sys.allocation_units a",
                        new QueryOptions { Pool = PoolName.Master, Dirty = true, Signal = signal });
                    if (rows[0]["usedMb"] != null) used[name] = Js.ToLong(rows[0]["usedMb"]);
                }
                catch (Exception err) when (err is not CancelledError)
                {
                    /* no access to this database: its used space stays unknown */
                }
            }
            _used[server] = (Js.NowMs(), used);
            return used;
        }

        /// <summary>A slow, optional read that is kept for a while; a failure is kept too, with its reason.</summary>
        private async Task<(List<Row>? Rows, string? Reason)> SlowAsync(
            ConcurrentDictionary<string, (long At, List<Row>? Rows, string? Reason)> cache, int keepMs, string server, bool force, string sql, PoolName pool, CancellationToken signal)
        {
            if (!force && cache.TryGetValue(server, out var cached) && Js.NowMs() - cached.At < keepMs) return (cached.Rows, cached.Reason);
            List<Row>? rows = null;
            string? reason = null;
            try
            {
                rows = await _db.ReadQueryAsync(sql, new QueryOptions { Pool = pool, Dirty = true, Signal = signal });
            }
            catch (Exception err) when (err is not CancelledError)
            {
                reason = err.Message;
            }
            cache[server] = (Js.NowMs(), rows, reason);
            return (rows, reason);
        }

        private async Task<object> ReadAsync(string server, bool force, CancellationToken signal)
        {
            var master = new QueryOptions { Pool = PoolName.Master, Dirty = true, Signal = signal };
            var filesTask = _db.ReadQueryAsync(
                @"SELECT DB_NAME(f.database_id) AS db, f.file_id AS fileId, f.name, f.type_desc AS type, f.physical_name AS path, f.state_desc AS state,
                         CONVERT(bigint, f.size) * 8 / 1024 AS sizeMb, f.max_size AS maxSize, f.growth, f.is_percent_growth AS percentGrowth,
                         v.volume_mount_point AS mount, v.logical_volume_name AS label,
                         v.total_bytes / 1048576 AS volumeTotalMb, v.available_bytes / 1048576 AS volumeFreeMb
                  FROM sys.master_files f
                  OUTER APPLY sys.dm_os_volume_stats(f.database_id, f.file_id) v
                  ORDER BY f.size DESC",
                master);
            var databasesTask = _db.ReadQueryAsync(
                @"SELECT d.name, d.state_desc AS state, d.recovery_model_desc AS recovery, d.log_reuse_wait_desc AS logWait,
                         HAS_DBACCESS(d.name) AS canOpen, GETDATE() AS now
                  FROM sys.databases d",
                master);
            var countersTask = _db.ReadQueryAsync(
                @"SELECT RTRIM(c.instance_name) AS db, RTRIM(c.counter_name) AS counter, c.cntr_value AS value
                  FROM sys.dm_os_performance_counters c
                  WHERE c.object_name LIKE '%:Databases%'
                    AND c.counter_name IN ('Log File(s) Size (KB)', 'Log File(s) Used Size (KB)')
                    AND c.instance_name NOT IN ('_Total', 'mssqlsystemresource')",
                master);
            var tempTask = _db.ReadQueryAsync(
                @"SELECT SUM(u.total_page_count) / 128 AS totalMb, SUM(u.unallocated_extent_page_count) / 128 AS freeMb,
                         SUM(u.user_object_reserved_page_count) / 128 AS userMb, SUM(u.internal_object_reserved_page_count) / 128 AS internalMb,
                         SUM(u.version_store_reserved_page_count) / 128 AS versionMb, SUM(u.mixed_extent_page_count) / 128 AS mixedMb
                  FROM tempdb.sys.dm_db_file_space_usage u",
                master);
            var tempSessionsTask = _db.ReadQueryAsync(
                $@"SELECT TOP ({SqlLimits.TempDbSessions}) u.session_id AS sessionId, s.login_name AS login, s.host_name AS host, s.program_name AS program,
                          s.status, s.last_request_start_time AS lastRequestAt,
                          (u.user_objects_alloc_page_count - u.user_objects_dealloc_page_count) / 128 AS userMb,
                          (u.internal_objects_alloc_page_count - u.internal_objects_dealloc_page_count) / 128 AS internalMb
                   FROM tempdb.sys.dm_db_session_space_usage u
                   JOIN sys.dm_exec_sessions s ON s.session_id = u.session_id
                   WHERE (u.user_objects_alloc_page_count - u.user_objects_dealloc_page_count)
                       + (u.internal_objects_alloc_page_count - u.internal_objects_dealloc_page_count) >= {StorageThresholds.TempDbSessionMinimumMb} * 128
                   ORDER BY (u.user_objects_alloc_page_count - u.user_objects_dealloc_page_count)
                          + (u.internal_objects_alloc_page_count - u.internal_objects_dealloc_page_count) DESC",
                master);
            await Task.WhenAll(filesTask, databasesTask, countersTask, tempTask);

            List<Row> tempSessions;
            try
            {
                tempSessions = await tempSessionsTask;
            }
            catch (Exception err) when (err is not CancelledError)
            {
                tempSessions = new List<Row>();
            }

            var databaseRows = databasesTask.Result;
            var now = (DateTime)databaseRows[0]["now"]!;
            var online = databaseRows.Where(r => (r["state"] as string) == "ONLINE" && Js.Truthy(r["canOpen"])).Select(r => (string)r["name"]!).ToList();
            var used = await UsedAsync(server, online, force, signal);

            // File growth and shrink events, from every file of the default trace (it keeps a few days at most).
            var (growthRows, growthReason) = await SlowAsync(
                _growth, CacheTimes.StorageGrowthEventsMs, server, force,
                $@"SELECT TOP ({SqlLimits.StorageGrowthEvents}) t.StartTime AS at, t.EventClass AS eventClass, t.DatabaseName AS db, t.FileName AS fileName,
                          CONVERT(bigint, t.IntegerData) * 8 / 1024 AS mb, t.Duration / 1000 AS ms, t.ApplicationName AS app, t.LoginName AS login
                   FROM sys.traces tr
                   CROSS APPLY sys.fn_trace_gettable(REVERSE(SUBSTRING(REVERSE(tr.path), CHARINDEX(CHAR(92), REVERSE(tr.path)), 260)) + 'log.trc', DEFAULT) t
                   WHERE tr.is_default = 1 AND t.EventClass IN (92, 93, 94, 95)
                   ORDER BY t.StartTime DESC",
                PoolName.Master, signal);

            // How far back the default trace goes: on a busy server its five small files can cover only a few hours.
            var (traceRows, _) = await SlowAsync(
                _traceStart, CacheTimes.StorageGrowthEventsMs, server, force,
                @"SELECT MIN(t.StartTime) AS traceFrom
                  FROM sys.traces tr
                  CROSS APPLY sys.fn_trace_gettable(REVERSE(SUBSTRING(REVERSE(tr.path), CHARINDEX(CHAR(92), REVERSE(tr.path)), 260)) + 'log.trc', DEFAULT) t
                  WHERE tr.is_default = 1",
                PoolName.Master, signal);

            // Size of each day's full backup: it is the space the database really uses, so its slope is the growth.
            var (backupRows, backupReason) = await SlowAsync(
                _backups, CacheTimes.StorageTrendMs, server, force,
                $@"SELECT b.database_name AS db, CONVERT(date, b.backup_finish_date) AS day, MAX(b.backup_size) / 1048576 AS mb
                   FROM msdb.dbo.backupset b
                   WHERE b.type = 'D' AND b.backup_finish_date >= DATEADD(DAY, -{SqlLimits.StorageTrendDays}, GETDATE())
                   GROUP BY b.database_name, CONVERT(date, b.backup_finish_date)",
                PoolName.Msdb, signal);

            var trendFrom = now.Date.AddDays(-StorageThresholds.TrendDays);
            var backups = (backupRows ?? new List<Row>())
                .GroupBy(r => (string)r["db"]!, StringComparer.OrdinalIgnoreCase)
                .ToDictionary(
                    g => g.Key,
                    g => g.Select(r => (Day: (DateTime)r["day"]!, Mb: Number(r["mb"]))).OrderBy(p => p.Day).ToList(),
                    StringComparer.OrdinalIgnoreCase);

            var logSize = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            var logUsed = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
            foreach (var c in countersTask.Result)
            {
                var target = ((string)c["counter"]!).Contains("Used", StringComparison.Ordinal) ? logUsed : logSize;
                target[(string)c["db"]!] = Js.ToLong(c["value"]) / 1024;
            }

            var issues = new List<HealthIssue>();
            var fileRows = filesTask.Result.Where(f => f["db"] != null).ToList();
            var filesByDb = fileRows.ToLookup(f => (string)f["db"]!, StringComparer.OrdinalIgnoreCase);

            object FileOf(Row f)
            {
                var sizeMb = Js.ToLong(f["sizeMb"]);
                var percent = Js.Truthy(f["percentGrowth"]);
                var growth = Js.ToLong(f["growth"]);
                var maxSize = Js.ToLong(f["maxSize"]);
                return new
                {
                    db = f["db"],
                    name = f["name"],
                    type = (f["type"] as string) == "LOG" ? "log" : (f["type"] as string) == "ROWS" ? "data" : (f["type"] as string)?.ToLowerInvariant(),
                    path = f["path"],
                    mount = f["mount"],
                    state = f["state"],
                    sizeMb,
                    growth = growth == 0 ? "none" : percent ? $"{growth}%" : $"{growth * 8 / 1024} MB",
                    nextGrowthMb = StorageMath.NextGrowthMb(sizeMb, growth, percent),
                    // max_size: -1 = until the disk is full, 268435456 pages = the 2 TB ceiling of a log file.
                    maxMb = maxSize <= 0 || maxSize >= 268435456 ? (long?)null : maxSize * 8 / 1024,
                };
            }

            var databases = new List<(string Name, object Json, double? Growth, long DataMb, long? UsedMb, string? Mount)>();
            foreach (var d in databaseRows)
            {
                var name = (string)d["name"]!;
                var files = filesByDb[name].ToList();
                var dataFiles = files.Where(f => (f["type"] as string) != "LOG").ToList();
                var dataMb = dataFiles.Sum(f => Js.ToLong(f["sizeMb"]));
                var logMb = files.Where(f => (f["type"] as string) == "LOG").Sum(f => Js.ToLong(f["sizeMb"]));
                long? usedMb = used.TryGetValue(name, out var u) ? Math.Min(u, dataMb) : null;
                long? logUsedMb = logUsed.TryGetValue(name, out var lu) ? lu : null;
                double? logUsedPercent = logUsedMb is long l && logMb > 0 ? Round1(l * 100.0 / logMb) : null;
                backups.TryGetValue(name, out var series);
                var recent = (series ?? new()).Where(p => p.Day >= trendFrom).ToList();
                var growth = StorageMath.GrowthPerDay(recent);
                var mount = dataFiles.OrderByDescending(f => Js.ToLong(f["sizeMb"])).Select(f => f["mount"] as string).FirstOrDefault();

                if (logUsedPercent >= StorageThresholds.LogUsedWarningPercent && logMb >= StorageThresholds.LogUsedMinimumMb)
                    issues.Add(new HealthIssue("warning", $"{name}: the log is {logUsedPercent}% full ({logUsedMb:N0} of {logMb:N0} MB). It is waiting on: {d["logWait"]}."));
                foreach (var f in files)
                {
                    var sizeMb = Js.ToLong(f["sizeMb"]);
                    if (Js.Truthy(f["percentGrowth"]) && sizeMb >= StorageThresholds.PercentGrowthLargeFileMb)
                        issues.Add(new HealthIssue("info", $"{name}: file {f["name"]} grows by {f["growth"]}%, so its next growth is about {StorageMath.NextGrowthMb(sizeMb, Js.ToLong(f["growth"]), true) / 1024.0:N1} GB in one step."));
                }

                databases.Add((name, new
                {
                    name,
                    state = d["state"],
                    recovery = d["recovery"],
                    logWait = d["logWait"],
                    dataMb,
                    dataUsedMb = usedMb,
                    logMb,
                    logUsedMb,
                    logUsedPercent,
                    totalMb = dataMb + logMb,
                    growthMbPerDay = growth is double g ? Round1(g) : (double?)null,
                    trend = (series ?? new()).Select(p => new { day = p.Day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), mb = Math.Round(p.Mb) }).ToList(),
                    files = files.Select(FileOf).ToList(),
                }, growth, dataMb, usedMb, mount));
            }

            var volumes = fileRows
                .Where(f => f["mount"] != null)
                .GroupBy(f => (string)f["mount"]!, StringComparer.OrdinalIgnoreCase)
                .OrderBy(g => g.Key, StringComparer.OrdinalIgnoreCase)
                .Select(g =>
                {
                    var totalMb = Js.ToLong(g.First()["volumeTotalMb"]);
                    var freeMb = Js.ToLong(g.First()["volumeFreeMb"]);
                    var freePercent = totalMb > 0 ? Round1(freeMb * 100.0 / totalMb) : 0;
                    var dataMb = g.Where(f => (f["type"] as string) != "LOG").Sum(f => Js.ToLong(f["sizeMb"]));
                    var logMb = g.Where(f => (f["type"] as string) == "LOG").Sum(f => Js.ToLong(f["sizeMb"]));
                    // Databases whose main data file is here and that are growing: their growth, and the room they
                    // still have inside their own files before the files must grow.
                    var growing = databases.Where(d => string.Equals(d.Mount, g.Key, StringComparison.OrdinalIgnoreCase) && d.Growth >= StorageThresholds.TrendFlatMbPerDay).ToList();
                    double? growth = growing.Count > 0 ? growing.Sum(d => d.Growth!.Value) : null;
                    var roomInside = growing.Sum(d => d.UsedMb is long u ? Math.Max(0, d.DataMb - u) : 0);
                    var days = StorageMath.DaysUntilFull(freeMb + roomInside, growth);
                    var label = $"{g.Key}{(g.First()["label"] is string l && l.Length > 0 ? $" ({l})" : "")}";

                    if (freePercent < StorageThresholds.VolumeFreeErrorPercent) issues.Add(new HealthIssue("error", $"Volume {label} has only {freePercent}% free ({freeMb / 1024.0:N1} GB)."));
                    else if (freePercent < StorageThresholds.VolumeFreeWarningPercent) issues.Add(new HealthIssue("warning", $"Volume {label} has {freePercent}% free ({freeMb / 1024.0:N1} GB)."));
                    if (days < StorageThresholds.DaysUntilFullError) issues.Add(new HealthIssue("error", $"Volume {label} is full in about {days} days at the current growth."));
                    else if (days < StorageThresholds.DaysUntilFullWarning) issues.Add(new HealthIssue("warning", $"Volume {label} is full in about {days} days at the current growth."));

                    return new
                    {
                        mount = g.Key,
                        label = g.First()["label"],
                        totalMb,
                        freeMb,
                        freePercent,
                        dataMb,
                        logMb,
                        otherMb = Math.Max(0, totalMb - freeMb - dataMb - logMb),
                        files = g.Count(),
                        growthMbPerDay = growth is double v ? Round1(v) : (double?)null,
                        growingDatabases = growing.Select(d => d.Name).ToList(),
                        daysUntilFull = days,
                    };
                })
                .ToList();

            var temp = tempTask.Result[0];
            var tempLogMb = filesByDb["tempdb"].Where(f => (f["type"] as string) == "LOG").Sum(f => Js.ToLong(f["sizeMb"]));
            var tempTotal = Js.ToLong(temp["totalMb"]);
            var tempFree = Js.ToLong(temp["freeMb"]);

            return new
            {
                server,
                available = true,
                reason = (string?)null,
                checkedAt = Serialize.FormatDate(now),
                health = ReplicationHealth.Worst(issues),
                issues = issues.OrderBy(i => i.Severity == "error" ? 0 : i.Severity == "warning" ? 1 : 2).Select(i => new { severity = i.Severity, text = i.Text }).ToList(),
                volumes,
                databases = databases.OrderByDescending(d => d.DataMb).Select(d => d.Json).ToList(),
                tempdb = new
                {
                    totalMb = tempTotal,
                    freeMb = tempFree,
                    usedPercent = tempTotal > 0 ? Round1((tempTotal - tempFree) * 100.0 / tempTotal) : 0,
                    userMb = Js.ToLong(temp["userMb"]),
                    internalMb = Js.ToLong(temp["internalMb"]),
                    versionStoreMb = Js.ToLong(temp["versionMb"]),
                    logMb = tempLogMb,
                    logUsedMb = logUsed.TryGetValue("tempdb", out var tl) ? tl : (long?)null,
                    files = filesByDb["tempdb"].Select(FileOf).ToList(),
                    sessions = tempSessions.Select(s => new
                    {
                        sessionId = Js.ToLong(s["sessionId"]),
                        login = s["login"],
                        host = s["host"],
                        program = s["program"],
                        status = s["status"],
                        lastRequestAt = Serialize.Value(s["lastRequestAt"]),
                        userMb = Js.ToLong(s["userMb"]),
                        internalMb = Js.ToLong(s["internalMb"]),
                    }).ToList(),
                },
                growthEvents = (growthRows ?? new List<Row>()).Select(e =>
                {
                    var c = Js.ToLong(e["eventClass"]);
                    return new
                    {
                        at = Serialize.Value(e["at"]),
                        kind = c is 92 or 93 ? "grow" : "shrink",
                        fileType = c is 92 or 94 ? "data" : "log",
                        db = e["db"],
                        file = e["fileName"],
                        mb = Js.ToLong(e["mb"]),
                        ms = Js.ToNullableLong(e["ms"]),
                        app = (e["app"] as string)?.Trim(),
                        login = e["login"],
                    };
                }).ToList(),
                growthEventsReason = growthReason,
                growthEventsFrom = traceRows is { Count: > 0 } ? Serialize.Value(traceRows[0]["traceFrom"]) : null,
                trendReason = backupReason,
                trendDays = StorageThresholds.TrendDays,
                thresholds = new
                {
                    volumeFreeWarningPercent = StorageThresholds.VolumeFreeWarningPercent,
                    volumeFreeErrorPercent = StorageThresholds.VolumeFreeErrorPercent,
                    daysUntilFullWarning = StorageThresholds.DaysUntilFullWarning,
                    daysUntilFullError = StorageThresholds.DaysUntilFullError,
                    logUsedWarningPercent = StorageThresholds.LogUsedWarningPercent,
                },
            };
        }
    }
}
