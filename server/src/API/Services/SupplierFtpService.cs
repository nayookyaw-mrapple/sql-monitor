using System.Collections.Concurrent;
using System.Diagnostics;
using API.Infrastructure;
using API.Models;
using FluentFTP;
using Microsoft.Data.SqlClient;

namespace API.Services
{
    /// <summary>
    /// What is waiting in each packaging supplier's FTP folders. The suppliers, their logins and their folders are read
    /// from the selected database (sw_CompanyT, the same rows the SQL Agent step "HQ - Packaging FTP GET" uses).
    /// View only: it connects, lists the two folders and disconnects. Nothing is downloaded, renamed or deleted.
    /// </summary>
    public sealed class SupplierFtpService
    {
        /// <summary>SQL Server's "Invalid object name": the table is not in this database.</summary>
        private const int InvalidObject = 208;

        private const string Columns =
            @"sc.CompanyID AS id, sc.CompanyName AS name,
              {0} AS host, {1} AS login, {2} AS secret, {3} AS collectFolder, {4} AS sendFolder";

        private static readonly string WithOverrides =
            "SELECT DISTINCT " + string.Format(Columns,
                "COALESCE(so.FTPURL, sc.PackageSupplierFTPURL)",
                "COALESCE(so.FTPUserName, sc.PackageSupplierFTPUserName)",
                "COALESCE(so.FTPPassword, sc.PackageSupplierFTPPassword)",
                "COALESCE(so.FTPToMRAFolder, sc.PackageSupplierRemoteFTPToMRAFolder)",
                "COALESCE(so.FTPFromMRAFolder, sc.PackageSupplierRemoteFTPFromMRAFolder)") +
            @" FROM dbo.sw_CompanyT sc
               LEFT JOIN dbo.pk_Supplier_FTP_OverrideT so ON so.SupplierCompanyID = sc.CompanyID
               WHERE sc.PackageSupplierFlag = 1 AND sc.PackageSupplierFTPURL > ''";

        private static readonly string WithoutOverrides =
            "SELECT DISTINCT " + string.Format(Columns,
                "sc.PackageSupplierFTPURL", "sc.PackageSupplierFTPUserName", "sc.PackageSupplierFTPPassword",
                "sc.PackageSupplierRemoteFTPToMRAFolder", "sc.PackageSupplierRemoteFTPFromMRAFolder") +
            @" FROM dbo.sw_CompanyT sc
               WHERE sc.PackageSupplierFlag = 1 AND sc.PackageSupplierFTPURL > ''";

        private readonly Db _db;
        private readonly TargetRegistry _targets;
        private readonly ILogger<SupplierFtpService> _logger;
        private readonly ConcurrentDictionary<string, (long At, object Answer)> _cache = new(StringComparer.OrdinalIgnoreCase);
        private readonly ConcurrentDictionary<string, SemaphoreSlim> _gates = new(StringComparer.OrdinalIgnoreCase);

        /// <summary>Creates the service.</summary>
        public SupplierFtpService(Db db, TargetRegistry targets, ILogger<SupplierFtpService> logger)
        {
            _db = db;
            _targets = targets;
            _logger = logger;
        }

        /// <summary>Every supplier with an FTP server in the selected database, with the files in its folders (or why they could not be read).</summary>
        public async Task<object> ListAsync(DataContext context, bool refresh, CancellationToken signal)
        {
            var target = _targets.Current;
            List<Row> rows;
            try
            {
                rows = await SuppliersAsync(context, signal);
            }
            catch (Exception err) when (err is not OperationCanceledException && err is not CancelledError)
            {
                return new { database = target.Database, reason = $"The supplier FTP settings could not be read from this database: {SupplierFtp.Reason(err)}", sites = Array.Empty<object>() };
            }

            var sites = await Task.WhenAll(rows
                .Select(r => new Supplier(
                    Js.ToLong(r["id"]),
                    Js.Str(r["name"]).Trim(),
                    Js.Str(r["host"]).Trim(),
                    Js.Str(r["login"]).Trim(),
                    Js.Str(r["secret"]),
                    Js.Str(r["collectFolder"]).Trim(),
                    Js.Str(r["sendFolder"]).Trim()))
                // Several override rows can say the same thing: one connection per supplier, server, login and folders.
                .DistinctBy(s => s.Key)
                .OrderBy(s => s.Name, StringComparer.OrdinalIgnoreCase)
                .Select(s => SiteAsync(target, s, refresh, signal)));
            return new { database = target.Database, reason = (string?)null, sites };
        }

        /// <summary>The suppliers as the collecting step reads them; a database without the overrides table uses the company rows alone.</summary>
        private async Task<List<Row>> SuppliersAsync(DataContext context, CancellationToken signal)
        {
            var opts = new QueryOptions { Context = context, Dirty = true, Signal = signal };
            try
            {
                return await _db.ReadQueryAsync(WithOverrides, opts);
            }
            catch (SqlException err) when (err.Number == InvalidObject && err.Message.Contains("pk_Supplier_FTP_OverrideT", StringComparison.OrdinalIgnoreCase))
            {
                return await _db.ReadQueryAsync(WithoutOverrides, opts);
            }
        }

        private async Task<object> SiteAsync(Target target, Supplier site, bool refresh, CancellationToken signal)
        {
            // One connection per supplier at a time: a second viewer waits and then gets the same answer.
            // A supplier can have more than one row (an override per kind of file), each with its own server and folders.
            var key = $"{target.Id}:{site.Key}";
            var gate = _gates.GetOrAdd(key, _ => new SemaphoreSlim(1, 1));
            await gate.WaitAsync(signal);
            try
            {
                var maxAge = refresh ? CacheTimes.SupplierFtpRefreshMs : CacheTimes.SupplierFtpMs;
                if (_cache.TryGetValue(key, out var hit) && Js.NowMs() - hit.At < maxAge) return hit.Answer;
                var answer = await ReadAsync(site, signal);
                _cache[key] = (Js.NowMs(), answer);
                return answer;
            }
            finally
            {
                gate.Release();
            }
        }

        private async Task<object> ReadAsync(Supplier site, CancellationToken signal)
        {
            var checkedAt = Serialize.FormatDate(DateTime.Now);
            object Answer(bool ok, string? error, long ms, string? times, IReadOnlyList<object> folders) => new
            {
                id = site.Id,
                name = site.Name,
                host = site.Host,
                port = ConfigDefaults.FtpPort,
                user = site.Login,
                ok,
                error,
                checkedAt,
                ms,
                times,
                folders,
            };

            if (site.Login.Length == 0 || site.Secret.Length == 0)
                return Answer(false, "The database has no FTP login or password for this supplier.", 0, null, []);

            var watch = Stopwatch.StartNew();
            var ftpConfig = new FtpConfig
            {
                ConnectTimeout = Limits.SupplierFtpTimeoutMs,
                ReadTimeout = Limits.SupplierFtpTimeoutMs,
                DataConnectionConnectTimeout = Limits.SupplierFtpTimeoutMs,
                DataConnectionReadTimeout = Limits.SupplierFtpTimeoutMs,
                // Plain FTP on port 21, the same as the SQL Agent step that collects the files.
                EncryptionMode = FtpEncryptionMode.None,
                RetryAttempts = 1,
            };
            var client = new AsyncFtpClient(site.Host, site.Login, site.Secret, ConfigDefaults.FtpPort, ftpConfig);
            try
            {
                await client.Connect(signal);
                // Servers that list with MLSD give times in UTC; the others give their own clock, which is shown as it is.
                var utc = client.HasFeature(FtpCapability.MLST);
                var folders = new List<object>
                {
                    await FolderAsync(client, SupplierFtpRoles.Collect, site.CollectFolder, utc, signal),
                    await FolderAsync(client, SupplierFtpRoles.Send, site.SendFolder, utc, signal),
                };
                return Answer(true, null, watch.ElapsedMilliseconds, utc ? "local" : "server", folders);
            }
            catch (OperationCanceledException) when (signal.IsCancellationRequested)
            {
                throw;
            }
            catch (Exception err)
            {
                _logger.LogWarning("[supplier-ftp] {Name} ({Host}) could not be read: {Message}", site.Name, site.Host, err.Message);
                return Answer(false, SupplierFtp.Reason(err), watch.ElapsedMilliseconds, null, []);
            }
            finally
            {
                try { await client.Disconnect(CancellationToken.None); } catch { /* already gone */ }
                client.Dispose();
            }
        }

        /// <summary>One folder's listing. A folder that cannot be listed says why and leaves the other folder readable.</summary>
        private static async Task<object> FolderAsync(AsyncFtpClient client, string role, string folder, bool utc, CancellationToken signal)
        {
            object Answer(bool ok, string? error, string? changedAt, bool truncated, IReadOnlyList<object> files) =>
                new { role, folder, ok, error, changedAt, truncated, files };

            var path = SupplierFtp.RemotePath(folder);
            if (path.Length == 0) return Answer(false, "The database names no folder.", null, false, []);
            try
            {
                if (!await client.DirectoryExists(path, signal)) return Answer(false, "This folder is not on the FTP server.", null, false, []);
                var items = await client.GetListing(path, FtpListOption.Auto, signal);
                var files = items
                    .Where(i => i.Name is not ("." or ".."))
                    .OrderBy(i => i.Type == FtpObjectType.Directory ? 1 : 0)
                    .ThenByDescending(i => i.Modified)
                    .ThenBy(i => i.Name, StringComparer.OrdinalIgnoreCase)
                    .Take(Limits.SupplierFtpFiles)
                    .Select(i => (object)new
                    {
                        name = i.Name,
                        kind = SupplierFtp.Kind(i.Type),
                        size = i.Type == FtpObjectType.File && i.Size >= 0 ? i.Size : (long?)null,
                        modifiedAt = SupplierFtp.Time(i.Modified, utc),
                    })
                    .ToList();

                // When the folder itself last changed: a file was put in it or taken out of it then.
                string? changedAt = null;
                try
                {
                    var info = await client.GetObjectInfo(path, false, signal);
                    if (info != null) changedAt = SupplierFtp.Time(info.Modified, utc);
                }
                catch (Exception err) when (err is not OperationCanceledException)
                {
                    // Not every FTP server tells: the listing is still good.
                }
                return Answer(true, null, changedAt, items.Length > files.Count, files);
            }
            catch (Exception err) when (err is not OperationCanceledException)
            {
                return Answer(false, SupplierFtp.Reason(err), null, false, []);
            }
        }

        private sealed record Supplier(long Id, string Name, string Host, string Login, string Secret, string CollectFolder, string SendFolder)
        {
            /// <summary>What makes one connection: the same supplier, server, login and folders are read once.</summary>
            public string Key => $"{Id}|{Host}|{Login}|{CollectFolder}|{SendFolder}".ToLowerInvariant();
        }
    }

    /// <summary>What a supplier's folder is for.</summary>
    public static class SupplierFtpRoles
    {
        /// <summary>The supplier puts files here and the SQL Agent step collects them.</summary>
        public const string Collect = "collect";

        /// <summary>The SQL Agent step puts files here for the supplier to take.</summary>
        public const string Send = "send";
    }

    /// <summary>The parts of the supplier FTP listing that need no connection.</summary>
    public static class SupplierFtp
    {
        /// <summary>The folder as an FTP path from the login folder, as the collecting step walks it: "data\mra_pickup" is "data/mra_pickup".</summary>
        public static string RemotePath(string folder) =>
            string.Join('/', folder.Replace('\\', '/').Split('/', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));

        /// <summary>file, folder or link.</summary>
        public static string Kind(FtpObjectType type) => type switch
        {
            FtpObjectType.Directory => "folder",
            FtpObjectType.Link => "link",
            _ => "file",
        };

        /// <summary>When the file was last written, in this server's time when the FTP server gave UTC; nothing when it gave no time.</summary>
        public static string? Time(DateTime modified, bool utc)
        {
            if (modified == DateTime.MinValue) return null;
            var at = utc ? DateTime.SpecifyKind(modified, DateTimeKind.Utc).ToLocalTime() : modified;
            return Serialize.FormatDate(at);
        }

        /// <summary>The failure in one line, with the innermost message, which is the one that names the cause.</summary>
        public static string Reason(Exception err)
        {
            var inner = err;
            while (inner.InnerException != null) inner = inner.InnerException;
            var text = inner.Message.Trim();
            return err is TimeoutException || inner is TimeoutException ? $"No answer from the FTP server in time. {text}" : text;
        }
    }
}
