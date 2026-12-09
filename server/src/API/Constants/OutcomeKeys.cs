namespace API.Constants
{
    /// <summary>How a sampled statement ended, as stored in the history and sent to the page.</summary>
    public static class OutcomeKeys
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
        public static readonly string[] Filter = { Failed, Warning, Ok, Unknown };

        /// <summary>Between a job's name and its step number in the history ("Job name · step 3").</summary>
        public const string JobStepMarker = " · step ";
    }

    /// <summary>
    /// Which sampled rows a recorded ending belongs to. A row is matched by when it was seen, so these are the
    /// margins around the job step run or the deadlock.
    /// </summary>
    public static class OutcomeMatching
    {
        /// <summary>A row seen in a run was first seen no earlier than this before the run started (rows are grouped per clock hour).</summary>
        public const int FirstSeenBeforeRunMinutes = 65;

        /// <summary>A row may be first seen up to this long after the run ended (the sampler's clock and Agent's differ slightly).</summary>
        public const int FirstSeenAfterRunSeconds = 5;

        /// <summary>A row must have been last seen no earlier than this before the run started.</summary>
        public const int LastSeenBeforeRunSeconds = 2;

        /// <summary>A deadlock victim's row was first seen no earlier than this before the deadlock.</summary>
        public const int VictimFirstSeenBeforeDays = 1;

        /// <summary>A deadlock victim's row may be first seen up to this long after the deadlock.</summary>
        public const int VictimFirstSeenAfterSeconds = 2;

        /// <summary>Added to the sampling interval: a running row was last seen up to that long before the deadlock.</summary>
        public const int VictimLastSeenMarginMs = 2000;

        /// <summary>The victim's request started no later than this after the deadlock.</summary>
        public const int VictimStartedAfterSeconds = 1;

        /// <summary>A row counts as still running when it was seen within this long of the sampler's last poll.</summary>
        public const int RunningWithinSeconds = 1;
    }
}
