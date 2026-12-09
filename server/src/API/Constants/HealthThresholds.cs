namespace API.Constants
{
    /// <summary>Replication health: where "fine" ends and a warning or an error begins.</summary>
    public static class ReplicationThresholds
    {
        /// <summary>Latency from publisher commit to subscriber, in milliseconds: warning from here.</summary>
        public const int LatencyWarningMs = 60 * Durations.SecondMs;

        /// <summary>Latency from publisher commit to subscriber, in milliseconds: error from here.</summary>
        public const int LatencyErrorMs = 5 * Durations.MinuteMs;

        /// <summary>Commands waiting in the distribution database: warning from here.</summary>
        public const long BacklogWarning = 50_000;

        /// <summary>Commands waiting in the distribution database: error from here.</summary>
        public const long BacklogError = 500_000;

        /// <summary>A running agent writes a history row at least every 5 minutes; silent for this long is a warning.</summary>
        public const int SilentAgentMinutes = 15;

        /// <summary>Canary row at the subscriber older than this, in seconds: warning.</summary>
        public const int CanaryWarningSeconds = 3 * 60;

        /// <summary>Canary row at the subscriber older than this, in seconds: error.</summary>
        public const int CanaryErrorSeconds = 10 * 60;

        /// <summary>Canary row at the publisher older than this, in seconds: the canary job itself has stopped.</summary>
        public const int CanaryJobStoppedSeconds = 5 * 60;

        /// <summary>Replication errors within this many hours count as recent.</summary>
        public const int RecentErrorHours = 1;
    }

    /// <summary>Names replication uses.</summary>
    public static class ReplicationNames
    {
        /// <summary>The canary table of a published database is this plus the database name, e.g. _Canary_MrApple.</summary>
        public const string CanaryTablePrefix = "_Canary_";

        /// <summary>Subscriber database name of the placeholder subscriptions SQL Server keeps for itself.</summary>
        public const string VirtualSubscriber = "virtual";

        /// <summary>History comments that hold performance figures as XML, not a message.</summary>
        public const string StatsCommentPrefix = "<stats";
    }

    /// <summary>Disk and file space: where "fine" ends and a warning or an error begins.</summary>
    public static class StorageThresholds
    {
        /// <summary>Volume free space, percent: warning below this.</summary>
        public const double VolumeFreeWarningPercent = 15;

        /// <summary>Volume free space, percent: error below this.</summary>
        public const double VolumeFreeErrorPercent = 8;

        /// <summary>Days until a volume is full: warning below this.</summary>
        public const int DaysUntilFullWarning = 90;

        /// <summary>Days until a volume is full: error below this.</summary>
        public const int DaysUntilFullError = 30;

        /// <summary>Further away than this (days) is not a forecast worth showing.</summary>
        public const int DaysUntilFullHorizon = 5 * 365;

        /// <summary>Log space in use, percent: warning from here.</summary>
        public const double LogUsedWarningPercent = 80;

        /// <summary>Logs smaller than this (MB) are not reported however full they are.</summary>
        public const long LogUsedMinimumMb = 1024;

        /// <summary>A file that grows by a percentage and is larger than this (MB) grows in very large steps.</summary>
        public const long PercentGrowthLargeFileMb = 10 * 1024;

        /// <summary>Growth trend: days of full backups looked at.</summary>
        public const int TrendDays = 30;

        /// <summary>Growth trend: fewest days with a backup before a trend is given.</summary>
        public const int TrendMinimumPoints = 5;

        /// <summary>Growth trend: the backups must cover at least this many days.</summary>
        public const int TrendMinimumSpanDays = 7;

        /// <summary>Growth below this (MB per day) counts as not growing.</summary>
        public const double TrendFlatMbPerDay = 1;

        /// <summary>TempDB sessions listed only when they hold at least this much (MB).</summary>
        public const int TempDbSessionMinimumMb = 1;
    }
}
