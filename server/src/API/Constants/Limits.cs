namespace API.Constants
{
    /// <summary>Most rows, items or characters something may hold.</summary>
    public static class Limits
    {
        /// <summary>Page sizes a list may ask for.</summary>
        public static readonly int[] PageSizes = { 10, 25, 50, 100, 200, 500 };

        /// <summary>Page size when none, or one that is not allowed, is asked for.</summary>
        public const int DefaultPageSize = 50;

        /// <summary>Largest page size worth looking up in the allowed list.</summary>
        public const int MaxPageSize = 1000;

        /// <summary>Most rows one history export can hold.</summary>
        public const int HistoryExportRows = 20_000;

        /// <summary>Reverse DNS: most addresses asked in one go.</summary>
        public const int ReverseDnsAddresses = 200;

        /// <summary>Reverse DNS: lookups running at the same time.</summary>
        public const int ReverseDnsParallel = 8;

        /// <summary>Reverse DNS: most answers kept in memory.</summary>
        public const int ReverseDnsCached = 5000;

        /// <summary>Replication: errors sent to the page.</summary>
        public const int ReplicationErrors = 100;

        /// <summary>History: most application cards sent for one filter.</summary>
        public const int HistoryAppCards = 60;

        /// <summary>The merged errors view reads (page × size) rows from every source, so it pages no deeper than this.</summary>
        public const int MergedErrorsDepth = 10_000;

        /// <summary>Live activity and latest changes: most rows one call returns.</summary>
        public const int ActivityRows = 1000;

        /// <summary>Live activity: rows returned when no limit is asked for.</summary>
        public const int ActivityDefaultRows = 200;

        /// <summary>Latest changes: rows returned when no limit is asked for.</summary>
        public const int LatestChangesDefaultRows = 100;

        /// <summary>Latest changes: longest filter text accepted.</summary>
        public const int LatestChangesFilterLength = 200;

        /// <summary>Live activity: events kept in memory per database.</summary>
        public const int MonitorEvents = 1000;

        /// <summary>Site / season combinations cached per database.</summary>
        public const int MonitorContexts = 6;

        /// <summary>Audit reader: records read per batch.</summary>
        public const int AuditBatchRows = 5000;

        /// <summary>Audit reader: batches per poll, so catching up on a backlog doesn't hold one long loop.</summary>
        public const int AuditBatchesPerPoll = 20;

        /// <summary>Audit reader: longest statement kept.</summary>
        public const int AuditStatementLength = 4000;

        /// <summary>Sampler: longest list of table names kept for a statement.</summary>
        public const int SampledTablesLength = 500;

        /// <summary>SQL Agent jobs: start of the first step's command shown in the list.</summary>
        public const int JobPreviewLength = 200;

        /// <summary>SQL Agent jobs: command text sent for searching.</summary>
        public const int JobSearchTextLength = 3000;

        /// <summary>SQL Agent jobs: procedures or files listed per job step.</summary>
        public const int JobCommandItems = 25;

        /// <summary>Login failures: log lines sent to the page.</summary>
        public const int LoginFailureEvents = 1000;

        /// <summary>Login failures: error log files read per server.</summary>
        public const int LoginFailureLogFiles = 30;

        /// <summary>Supplier FTP: files listed per supplier.</summary>
        public const int SupplierFtpFiles = 2000;

        /// <summary>Supplier FTP: longest wait for the FTP server to connect or answer.</summary>
        public const int SupplierFtpTimeoutMs = 10_000;

        /// <summary>Error log read: seconds before it is given up.</summary>
        public const int ErrorLogTimeoutSeconds = 120;

        /// <summary>Error log read: longest search text SQL Server accepts.</summary>
        public const int ErrorLogSearchLength = 255;
    }
}
