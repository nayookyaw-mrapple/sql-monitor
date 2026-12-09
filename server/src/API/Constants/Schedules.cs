namespace API.Constants
{
    /// <summary>How often the background work runs, and how long it waits after a failure.</summary>
    public static class Schedules
    {
        /// <summary>Look for new databases on the servers.</summary>
        public const int DiscoverEveryMinutes = 30;

        /// <summary>Stop monitoring databases nobody is looking at.</summary>
        public const int StopIdleEveryMinutes = 1;

        /// <summary>Delete history older than the retention.</summary>
        public const int PruneHistoryEveryHours = 1;

        /// <summary>Outcome recorder: read SQL Agent's finished job steps.</summary>
        public const int OutcomePollMs = 20 * Durations.SecondMs;

        /// <summary>Outcome recorder: read the deadlock reports.</summary>
        public const int OutcomeDeadlocksEveryMs = 5 * Durations.MinuteMs;

        /// <summary>Outcome recorder: wait after a failure.</summary>
        public const int OutcomeRetryAfterErrorMs = 60 * Durations.SecondMs;

        /// <summary>
        /// Outcome recorder: a job step is applied only once it ended this long ago, plus two sampling intervals, so
        /// the sampler has saved its rows first.
        /// </summary>
        public const int OutcomeSettleMs = 10 * Durations.SecondMs;

        /// <summary>Sampler: least wait after a failure.</summary>
        public const int SamplerRetryAfterErrorMs = 30 * Durations.SecondMs;

        /// <summary>Sampler: furthest it looks back for finished batches after a gap.</summary>
        public const int SamplerLookBackMaxMs = 10 * Durations.MinuteMs;

        /// <summary>Sampler: margin added to the look-back so nothing between two polls is missed.</summary>
        public const int SamplerLookBackMarginMs = 3 * Durations.SecondMs;
    }
}
