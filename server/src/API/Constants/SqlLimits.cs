namespace API.Constants
{
    /// <summary>Row and text limits written into the SQL the monitor sends.</summary>
    public static class SqlLimits
    {
        /// <summary>Replication: newest error lines read (one error is usually three lines).</summary>
        public const int ReplicationErrorLines = 300;

        /// <summary>Replication: longest error or agent message read.</summary>
        public const int ReplicationMessageLength = 2000;

        /// <summary>Replication: hours of agent history behind the latency chart.</summary>
        public const int ReplicationTrendHours = 24;

        /// <summary>Replication: minutes per point of the latency chart.</summary>
        public const int ReplicationTrendBucketMinutes = 10;

        /// <summary>Disk space: newest file growth and shrink events read from the default trace.</summary>
        public const int StorageGrowthEvents = 200;

        /// <summary>Disk space: days of full backups read for the growth trend.</summary>
        public const int StorageTrendDays = 60;

        /// <summary>Disk space: TempDB sessions listed.</summary>
        public const int TempDbSessions = 10;

        /// <summary>Longest SQL text read for one statement, batch or input buffer.</summary>
        public const int TextLength = 4000;

        /// <summary>Table viewer: distinct actions offered in the filter.</summary>
        public const int ActionChoices = 50;

        /// <summary>Table viewer: newest rows read from a table as a sample.</summary>
        public const int SampleRows = 5;

        /// <summary>SQL Agent jobs list: start of each step's command read for the list and the search.</summary>
        public const int JobListCommandLength = 8000;

        /// <summary>SQL Agent job detail: command text read per step.</summary>
        public const int JobDetailCommandLength = 30000;

        /// <summary>SQL Agent job detail: newest history rows read.</summary>
        public const int JobHistoryRows = 400;

        /// <summary>Errors: most frequent messages listed.</summary>
        public const int RecurringErrors = 25;

        /// <summary>Errors: start of the message that recurring errors are grouped by.</summary>
        public const int RecurringErrorMessageLength = 300;

        /// <summary>Outcome recorder: finished job steps read per look.</summary>
        public const int OutcomeJobSteps = 5000;

        /// <summary>Outcome recorder: start of Agent's message kept with a result.</summary>
        public const int OutcomeMessageLength = 1000;

        /// <summary>SQL activity: open transactions listed.</summary>
        public const int OpenTransactions = 100;

        /// <summary>SQL activity: lock groups listed.</summary>
        public const int LockRows = 500;

        /// <summary>SQL activity: procedures listed in the statistics.</summary>
        public const int ProcedureStats = 300;
    }
}
