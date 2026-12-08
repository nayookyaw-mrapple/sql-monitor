using System.Collections.Concurrent;
using System.Globalization;
using System.Text.RegularExpressions;
using API.Configuration;
using API.Infrastructure;

namespace API.Services
{
    /// <summary>What one "Login failed" line of the SQL Server error log says.</summary>
    public sealed record LoginFailureLine(string? Login, string Reason, string? ClientIp, string? Database, string Kind);

    /// <summary>The state of one database on one server, as far as it explains a failed login.</summary>
    public sealed record DatabaseState(string State, string Access, string? Role, string? SecondaryReads);

    /// <summary>Reads "Login failed" lines and turns them into a cause in plain words.</summary>
    public static class LoginFailureText
    {
        private static readonly Regex LoginName = new(@"Login failed for user '([^']*)'", RegexOptions.Compiled);
        private static readonly Regex Client = new(@"\[CLIENT:\s*([^\]]+)\]", RegexOptions.Compiled);
        private static readonly Regex ReasonPart = new(@"Reason:\s*(.*)$", RegexOptions.Compiled | RegexOptions.Singleline);
        private static readonly Regex DatabaseName = new(@"database '([^']+)'", RegexOptions.Compiled);

        /// <summary>Splits one error log line into login, reason, client address and database.</summary>
        public static LoginFailureLine Parse(string text)
        {
            var line = text.Trim();
            var client = Client.Match(line);
            var body = (client.Success ? line.Remove(client.Index, client.Length) : line).Trim();

            var login = LoginName.Match(body);
            var reasonMatch = ReasonPart.Match(body);
            string reason;
            if (reasonMatch.Success) reason = reasonMatch.Groups[1].Value.Trim();
            else if (login.Success) reason = body.Substring(login.Index + login.Length).Trim().TrimStart('.').Trim();
            else reason = body.StartsWith("Login failed.", StringComparison.OrdinalIgnoreCase) ? body.Substring("Login failed.".Length).Trim() : body;
            if (reason.Length == 0) reason = "No reason given.";

            var database = DatabaseName.Match(reason);
            var name = login.Success ? login.Groups[1].Value : null;
            return new LoginFailureLine(
                string.IsNullOrEmpty(name) ? null : name,
                reason,
                client.Success ? client.Groups[1].Value.Trim() : null,
                database.Success ? database.Groups[1].Value : null,
                KindOf(reason));
        }

        /// <summary>The kind of failure, from the reason SQL Server wrote.</summary>
        public static string KindOf(string reason)
        {
            bool Has(string part) => reason.Contains(part, StringComparison.OrdinalIgnoreCase);

            if (Has("Failed to open the")) return "database";
            if (Has("Password did not match") || Has("password is incorrect")) return "password";
            if (Has("Could not find a login matching")) return "no-login";
            if (Has("disabled")) return "disabled";
            if (Has("expired") || Has("must be changed")) return "expired";
            if (Has("locked out")) return "locked";
            if (Has("untrusted domain")) return "untrusted";
            if (Has("Integrated authentication only") || Has("Windows authentication only")) return "sql-auth-off";
            if (Has("server access validation failed") || Has("Connect SQL") || Has("connect endpoint")) return "no-access";
            if (Has("single user") || Has("only administrators can connect")) return "single-user";
            return "other";
        }

        /// <summary>A short name for the kind of failure.</summary>
        public static string Title(string kind) => kind switch
        {
            "database" => "Database cannot be opened",
            "password" => "Wrong password",
            "no-login" => "Login does not exist",
            "disabled" => "Login disabled",
            "expired" => "Password expired",
            "locked" => "Login locked out",
            "untrusted" => "Windows account not trusted",
            "sql-auth-off" => "SQL logins not allowed",
            "no-access" => "No permission to connect",
            "single-user" => "Server in single-user mode",
            _ => "Other",
        };

        /// <summary>
        /// The likely cause and what to check. For a database that cannot be opened, <paramref name="states"/>
        /// (the databases of that server) says whether it is missing, offline or a secondary copy.
        /// </summary>
        public static (string Cause, string Check) Explain(LoginFailureLine line, string server, IReadOnlyDictionary<string, DatabaseState>? states)
        {
            var who = line.Login is null ? "The client" : $"Login '{line.Login}'";
            switch (line.Kind)
            {
                case "database":
                    return ExplainDatabase(line, server, states);
                case "password":
                    return ($"{who} sent the wrong password.",
                        "The password stored in the application, report data source or linked server is out of date. Update it there, or reset the login's password and update every place that uses it.");
                case "no-login":
                    return ($"{who} does not exist on {server}.",
                        "Either the client is connecting to the wrong server, or the login was not copied when the databases moved. Create the login here or fix the client's server name.");
                case "disabled":
                    return ($"{who} is disabled on {server}.", "A DBA has to enable the login, or the client should use a different one.");
                case "expired":
                    return ($"{who} has a password that has expired or must be changed.",
                        "A DBA has to set a new password (or turn off expiry for a service login), then update it where the login is used.");
                case "locked":
                    return ($"{who} is locked out after too many wrong passwords.",
                        "Find the client still sending the old password (see the client address), fix it, then have a DBA unlock the login.");
                case "untrusted":
                    return ("A Windows login came from an account or machine this server does not trust.",
                        "Usually a local (non-domain) account, a machine outside the domain, or a Kerberos / SPN problem. Check which account the client runs as.");
                case "sql-auth-off":
                    return ($"{who} tried a SQL login, but {server} only accepts Windows logins.",
                        "Use a Windows account, or have a DBA switch the server to mixed mode.");
                case "no-access":
                    return ($"{who} is known but is not allowed to connect to {server}.",
                        "The login (or the Windows group it comes through) lacks CONNECT SQL, or the account is not a login on this server at all.");
                case "single-user":
                    return ($"{server} is in single-user or administrator-only mode.", "Wait for the maintenance to finish; only an administrator connection is accepted.");
                default:
                    return (line.Reason, "No explanation is built in for this reason. Read the full message below.");
            }
        }

        private static (string Cause, string Check) ExplainDatabase(LoginFailureLine line, string server, IReadOnlyDictionary<string, DatabaseState>? states)
        {
            var db = line.Database ?? "the database";
            var who = line.Login is null ? "the login" : $"login '{line.Login}'";
            if (line.Database is null || states is null)
                return ($"The login is valid, but {db} could not be opened on {server}.", "Check that the database exists, is online and that the login has a user in it.");

            if (!states.TryGetValue(line.Database, out var s))
                return ($"Database '{db}' does not exist on {server}.",
                    "The client is connecting to the wrong server or asks for the wrong database name. Check its connection string or data source.");

            if (!string.Equals(s.State, "ONLINE", StringComparison.OrdinalIgnoreCase))
                return ($"Database '{db}' is {s.State} on {server}, so nobody can open it there.",
                    "If the database was moved to another server, the client still points at this one: change its connection string or report data source to the new server.");

            if (string.Equals(s.Role, "SECONDARY", StringComparison.OrdinalIgnoreCase) && !string.Equals(s.SecondaryReads, "ALL", StringComparison.OrdinalIgnoreCase))
                return ($"{server} holds the secondary copy of '{db}', which does not accept connections.",
                    "Connect through the availability group listener, not this node's own name.");

            if (!string.Equals(s.Access, "MULTI_USER", StringComparison.OrdinalIgnoreCase))
                return ($"Database '{db}' is in {s.Access} mode on {server}.", "Only one or restricted connections are allowed until a DBA sets it back to MULTI_USER.");

            return ($"Database '{db}' is online on {server}, so the problem is {who} itself: it has no user in that database, the user is orphaned, or CONNECT is denied.",
                "Compare the login with the users of the database. After a restore or a move, the database user often has to be mapped to the login again.");
        }
    }

    /// <summary>
    /// Failed logins on every server in DB_SERVERS, read from each SQL Server's own error log (which records
    /// failed logins by default). Grouped by server, login, reason and client, each with a likely cause.
    /// Nothing is written or changed.
    /// </summary>
    public sealed class LoginFailureService
    {
        /// <summary>Window choices, in days.</summary>
        public static readonly int[] DayChoices = { 1, 7, 30 };

        private const string SearchText = "Login failed";
        private const int MaxEvents = 1000;
        private const int MaxFiles = 30;

        private readonly Db _db;
        private readonly MonitorConfig _config;
        private readonly ConcurrentDictionary<int, (long At, object Data)> _cache = new();

        /// <summary>Creates the service.</summary>
        public LoginFailureService(Db db, MonitorConfig config)
        {
            _db = db;
            _config = config;
        }

        /// <summary>
        /// How long an answer is reused. The one-day view feeds the new-error alerts, which check every 5 seconds, so it is
        /// kept only a few seconds; the longer views read more log and are kept a minute.
        /// </summary>
        private static int CacheMs(int days) => days <= 1 ? 4_000 : 60_000;

        /// <summary>Failed logins of the last <paramref name="days"/> days on every configured server (cached, see CacheMs).</summary>
        public async Task<object> FailuresAsync(int days, bool force, CancellationToken signal)
        {
            if (!force && _cache.TryGetValue(days, out var cached) && Js.NowMs() - cached.At < CacheMs(days)) return cached.Data;

            var from = DateTime.Now.AddDays(-days);
            var perServer = await Task.WhenAll(_config.Servers.Select(s => ReadServerAsync(s, from, signal)));

            // The same client address on any server: the host name it reports, when there is only one.
            var hosts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var ambiguous = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var (ip, host) in perServer.SelectMany(s => s.Hosts))
            {
                if (ambiguous.Contains(ip)) continue;
                if (hosts.TryGetValue(ip, out var known) && !string.Equals(known, host, StringComparison.OrdinalIgnoreCase))
                {
                    hosts.Remove(ip);
                    ambiguous.Add(ip);
                }
                else hosts[ip] = host;
            }
            string? HostOf(string? ip) => ip != null && hosts.TryGetValue(ip, out var h) ? h : null;

            var all = perServer.SelectMany(s => s.Events.Select(e => (s.Server, s.States, Event: e))).ToList();

            var groups = all
                .GroupBy(x => (x.Server, x.Event.Line.Login, x.Event.Line.Reason, x.Event.Line.ClientIp))
                .Select(g =>
                {
                    var first = g.First();
                    var line = first.Event.Line;
                    var (cause, check) = LoginFailureText.Explain(line, first.Server, first.States);
                    var last = g.Max(x => x.Event.At);
                    return new
                    {
                        server = first.Server,
                        login = line.Login,
                        kind = line.Kind,
                        title = LoginFailureText.Title(line.Kind),
                        reason = line.Reason,
                        database = line.Database,
                        clientIp = line.ClientIp,
                        clientHost = HostOf(line.ClientIp),
                        count = g.Count(),
                        firstAt = Serialize.FormatDate(g.Min(x => x.Event.At)),
                        lastAt = Serialize.FormatDate(last),
                        cause,
                        check,
                        Last = last,
                    };
                })
                .OrderByDescending(g => g.Last)
                .Select(g => new { g.server, g.login, g.kind, g.title, g.reason, g.database, g.clientIp, g.clientHost, g.count, g.firstAt, g.lastAt, g.cause, g.check })
                .ToList();

            var events = all
                .OrderByDescending(x => x.Event.At)
                .Take(MaxEvents)
                .Select(x => new
                {
                    at = Serialize.FormatDate(x.Event.At),
                    server = x.Server,
                    login = x.Event.Line.Login,
                    kind = x.Event.Line.Kind,
                    clientIp = x.Event.Line.ClientIp,
                    clientHost = HostOf(x.Event.Line.ClientIp),
                    text = x.Event.Text,
                })
                .ToList();

            object data = new
            {
                days,
                from = Serialize.FormatDate(from),
                total = all.Count,
                eventLimit = MaxEvents,
                servers = perServer.Select(s => new
                {
                    server = s.Server,
                    available = s.Reason is null,
                    reason = s.Reason,
                    files = s.Files,
                    oldestFileAt = s.OldestFileAt is { } o ? Serialize.FormatDate(o) : null,
                    failures = s.Events.Count,
                }).ToList(),
                groups,
                events,
            };
            _cache[days] = (Js.NowMs(), data);
            return data;
        }

        private async Task<ServerResult> ReadServerAsync(string server, DateTime from, CancellationToken signal)
        {
            var result = new ServerResult { Server = server };
            try
            {
                // Which files can hold lines from the window: the current one, and every older one last written inside it.
                var files = await _db.ErrorLogFilesAsync(server, signal);
                result.Files = files.Count;
                var toRead = new List<int>();
                foreach (var f in files.Take(MaxFiles))
                {
                    var number = (int)Js.ToLong(f.Values.ElementAtOrDefault(0));
                    var written = FileDate(f.Values.ElementAtOrDefault(1));
                    if (written is { } w && (result.OldestFileAt is null || w < result.OldestFileAt)) result.OldestFileAt = w;
                    if (number == 0 || written is null || written >= from) toRead.Add(number);
                }
                if (toRead.Count == 0) toRead.Add(0);

                foreach (var number in toRead)
                {
                    foreach (var row in await _db.ReadErrorLogAsync(server, number, SearchText, from, signal))
                    {
                        if (row.GetValueOrDefault("LogDate") is not DateTime at || row.GetValueOrDefault("Text") is not string text) continue;
                        result.Events.Add(new FailureEvent(at, text.Trim(), LoginFailureText.Parse(text)));
                    }
                }
            }
            catch (Exception err) when (err is not CancelledError)
            {
                result.Reason = err.Message;
                return result;
            }

            // Both lookups only add detail: without them the failures are still listed.
            try
            {
                var dbs = await _db.ReadQueryAsync(
                    @"SELECT d.name, d.state_desc AS state, d.user_access_desc AS access,
                             (SELECT TOP (1) rs.role_desc FROM sys.dm_hadr_availability_replica_states rs
                              WHERE rs.replica_id = d.replica_id AND rs.is_local = 1) AS role,
                             (SELECT TOP (1) ar.secondary_role_allow_connections_desc FROM sys.availability_replicas ar
                              WHERE ar.replica_id = d.replica_id) AS secondaryReads
                      FROM sys.databases d",
                    new QueryOptions { Pool = PoolName.Master, Server = server, Signal = signal });
                var states = new Dictionary<string, DatabaseState>(StringComparer.OrdinalIgnoreCase);
                foreach (var d in dbs)
                {
                    states[Js.Str(d["name"])] = new DatabaseState(Js.Str(d["state"]), Js.Str(d["access"]), Js.Text(d["role"]), Js.Text(d["secondaryReads"]));
                }
                result.States = states;
            }
            catch (Exception err) when (err is not CancelledError)
            {
                /* the cause is then given without the database state */
            }

            try
            {
                var conns = await _db.ReadQueryAsync(
                    @"SELECT c.client_net_address AS ip, MAX(s.host_name) AS host
                      FROM sys.dm_exec_connections c
                      JOIN sys.dm_exec_sessions s ON s.session_id = c.session_id
                      WHERE s.is_user_process = 1 AND s.host_name IS NOT NULL AND s.host_name <> '' AND c.client_net_address LIKE '%[0-9].%'
                      GROUP BY c.client_net_address
                      HAVING COUNT(DISTINCT s.host_name) = 1",
                    new QueryOptions { Pool = PoolName.Master, Server = server, Signal = signal });
                foreach (var c in conns)
                {
                    if (Js.Text(c["ip"]) is { Length: > 0 } ip && Js.Text(c["host"]) is { Length: > 0 } host) result.Hosts.Add((ip, host.Trim()));
                }
            }
            catch (Exception err) when (err is not CancelledError)
            {
                /* client addresses are then shown without a host name */
            }

            return result;
        }

        /// <summary>xp_enumerrorlogs gives the date as text ("12/09/2026  11:41") or as a date, depending on the version.</summary>
        private static DateTime? FileDate(object? value)
        {
            if (value is DateTime d) return d;
            if (value is not string s) return null;
            var text = Regex.Replace(s.Trim(), @"\s+", " ");
            return DateTime.TryParseExact(text, new[] { "MM/dd/yyyy HH:mm", "M/d/yyyy HH:mm", "MM/dd/yyyy H:mm" }, CultureInfo.InvariantCulture, DateTimeStyles.None, out var parsed)
                ? parsed
                : null;
        }

        private sealed record FailureEvent(DateTime At, string Text, LoginFailureLine Line);

        private sealed class ServerResult
        {
            public required string Server { get; init; }

            public string? Reason { get; set; }

            public int Files { get; set; }

            public DateTime? OldestFileAt { get; set; }

            public List<FailureEvent> Events { get; } = new();

            public IReadOnlyDictionary<string, DatabaseState>? States { get; set; }

            public List<(string Ip, string Host)> Hosts { get; } = new();
        }
    }
}
