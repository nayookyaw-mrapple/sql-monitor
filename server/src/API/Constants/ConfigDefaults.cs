namespace API.Constants
{
    /// <summary>What a setting is when server/.env does not give it, and the least some settings may be.</summary>
    public static class ConfigDefaults
    {
        /// <summary>PORT.</summary>
        public const int Port = 3000;

        /// <summary>CORS_ORIGIN: the client's development address.</summary>
        public const string CorsOrigin = "http://localhost:4300";

        /// <summary>DB_REQUEST_TIMEOUT_MS.</summary>
        public const int DbRequestTimeoutMs = 300_000;

        /// <summary>TARGET_IDLE_MS: a database nobody looks at stops being monitored after this long.</summary>
        public const int TargetIdleMs = 60 * Durations.MinuteMs;

        /// <summary>DEFAULT_SITE_ID.</summary>
        public const int DefaultSiteId = 1;

        /// <summary>TABLE_PATTERN: the tables the monitor watches.</summary>
        public const string TablePattern = "%HistoryT";

        /// <summary>ACTIVITY_POLL_MS.</summary>
        public const int ActivityPollMs = 15_000;

        /// <summary>CATALOG_REFRESH_MS.</summary>
        public const int CatalogRefreshMs = 10 * Durations.MinuteMs;

        /// <summary>LAST_CHANGE_SCAN_MAX_ROWS.</summary>
        public const int LastChangeScanMaxRows = 1_000_000;

        /// <summary>LAST_CHANGE_REFRESH_MS.</summary>
        public const int LastChangeRefreshMs = 15 * Durations.MinuteMs;

        /// <summary>LARGE_TABLE_ROWS.</summary>
        public const int LargeTableRows = 1_000_000;

        /// <summary>LOG_PATH: folder of the log files, inside the server folder unless a full path is given.</summary>
        public const string LogPath = "logs";

        /// <summary>LOG_RETENTION_DAYS: log files older than this are deleted.</summary>
        public const int LogRetentionDays = 30;

        /// <summary>LOG_RETENTION_DAYS can not be less than this.</summary>
        public const int LogRetentionMinDays = 1;

        /// <summary>Supplier FTP: the port the collecting SQL Agent step uses.</summary>
        public const int FtpPort = 21;

        /// <summary>HISTORY_DB_PATH.</summary>
        public const string HistoryDbPath = "data/history.db";

        /// <summary>HISTORY_SAMPLE_MS.</summary>
        public const int HistorySampleMs = 5000;

        /// <summary>Least HISTORY_SAMPLE_MS.</summary>
        public const int HistorySampleMinMs = 1000;

        /// <summary>HISTORY_AUDIT_POLL_MS.</summary>
        public const int HistoryAuditPollMs = 30_000;

        /// <summary>Least HISTORY_AUDIT_POLL_MS.</summary>
        public const int HistoryAuditPollMinMs = 5000;

        /// <summary>HISTORY_RETENTION_DAYS.</summary>
        public const int HistoryRetentionDays = 30;

        /// <summary>Least HISTORY_RETENTION_DAYS.</summary>
        public const int HistoryRetentionMinDays = 1;

        /// <summary>HISTORY_AUDIT_NAME.</summary>
        public const string HistoryAuditName = "SQL_Monitor_Audit";
    }
}
