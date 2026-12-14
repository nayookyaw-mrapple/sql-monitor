namespace API.Constants
{
    /// <summary>How long an answer is reused before it is read from SQL Server again, in milliseconds.</summary>
    public static class CacheTimes
    {
        /// <summary>SQL Agent jobs list.</summary>
        public const int AgentJobsMs = 10 * Durations.SecondMs;

        /// <summary>Job id to job name, used to name Agent sessions.</summary>
        public const int AgentJobNamesMs = 5 * Durations.MinuteMs;

        /// <summary>Counts per error source.</summary>
        public const int ErrorSourceStatsMs = 30 * Durations.SecondMs;

        /// <summary>An error source whose table is not in the database is tried again after this long.</summary>
        public const int MissingErrorSourceMs = 30 * Durations.MinuteMs;

        /// <summary>An error source the login may not read is tried again after this long.</summary>
        public const int DeniedErrorSourceMs = 5 * Durations.MinuteMs;

        /// <summary>Login failures, one-day view: it feeds the new-error alerts, which check every 5 seconds.</summary>
        public const int LoginFailuresDayMs = 4 * Durations.SecondMs;

        /// <summary>Login failures, longer views: they read more log.</summary>
        public const int LoginFailuresLongerMs = 60 * Durations.SecondMs;

        /// <summary>Latest changes inside a date range.</summary>
        public const int LatestChangesRangeMs = 20 * Durations.SecondMs;

        /// <summary>Deadlock reports.</summary>
        public const int DeadlocksMs = 60 * Durations.SecondMs;

        /// <summary>Reverse DNS: a name that was found is kept this long.</summary>
        public const int ReverseDnsHitMs = 60 * Durations.MinuteMs;

        /// <summary>Reverse DNS: an address without a name is asked again after this long.</summary>
        public const int ReverseDnsMissMs = 15 * Durations.MinuteMs;

        /// <summary>Reverse DNS: longest a page load waits for names it has not asked for before. Later answers show on the next refresh.</summary>
        public const int ReverseDnsWaitMs = 250;

        /// <summary>Replication health.</summary>
        public const int ReplicationMs = 10 * Durations.SecondMs;

        /// <summary>Disk and file space: volumes, files and TempDB.</summary>
        public const int StorageMs = 30 * Durations.SecondMs;

        /// <summary>Disk and file space: space used inside each database (one read per database).</summary>
        public const int StorageUsedMs = 5 * Durations.MinuteMs;

        /// <summary>Disk and file space: file growth events (reads the default trace files).</summary>
        public const int StorageGrowthEventsMs = 5 * Durations.MinuteMs;

        /// <summary>Disk and file space: backup sizes behind the growth trend.</summary>
        public const int StorageTrendMs = 30 * Durations.MinuteMs;

        /// <summary>Supplier FTP: a folder listing is reused this long, so viewers do not keep logging in to a supplier's server.</summary>
        public const int SupplierFtpMs = 60 * Durations.SecondMs;

        /// <summary>Supplier FTP: the Refresh button may ask again after this long.</summary>
        public const int SupplierFtpRefreshMs = 30 * Durations.SecondMs;

        /// <summary>Where the audit writes its files.</summary>
        public const int AuditFileLookupMs = 5 * Durations.MinuteMs;
    }
}
