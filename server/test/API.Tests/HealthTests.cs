using API.Constants;
using API.Services;
using Xunit;

namespace API.Tests
{
    /// <summary>The rules behind the Replication health and Disk space pages.</summary>
    public sealed class HealthTests
    {
        private static readonly DateTime Now = new(2026, 12, 10, 9, 0, 0);

        private static List<(DateTime Day, double Mb)> Series(int days, double start, double perDay) =>
            Enumerable.Range(0, days).Select(i => (Now.Date.AddDays(i - days), start + perDay * i)).ToList();

        [Fact]
        public void Growth_is_the_slope_of_the_backup_sizes()
        {
            Assert.Equal(250, StorageMath.GrowthPerDay(Series(14, 100_000, 250))!.Value, 3);
            Assert.Equal(-400, StorageMath.GrowthPerDay(Series(14, 100_000, -400))!.Value, 3);
        }

        [Fact]
        public void Growth_is_unknown_with_too_few_backups_or_too_short_a_time()
        {
            Assert.Null(StorageMath.GrowthPerDay(Series(StorageThresholds.TrendMinimumPoints - 1, 1000, 10)));
            // Enough points, but all within a few days.
            Assert.Null(StorageMath.GrowthPerDay(Series(StorageThresholds.TrendMinimumSpanDays, 1000, 10)));
            Assert.Null(StorageMath.GrowthPerDay(new List<(DateTime, double)>()));
        }

        [Fact]
        public void Days_until_full_divides_the_room_by_the_growth()
        {
            Assert.Equal(100, StorageMath.DaysUntilFull(100_000, 1000));
            Assert.Equal(0, StorageMath.DaysUntilFull(-5, 1000));
        }

        [Fact]
        public void Days_until_full_is_not_given_when_not_growing_or_too_far_away()
        {
            Assert.Null(StorageMath.DaysUntilFull(100_000, null));
            Assert.Null(StorageMath.DaysUntilFull(100_000, -50));
            Assert.Null(StorageMath.DaysUntilFull(100_000, StorageThresholds.TrendFlatMbPerDay / 2));
            Assert.Null(StorageMath.DaysUntilFull(10_000_000, 2));
        }

        [Fact]
        public void Next_growth_of_a_file()
        {
            Assert.Equal(19_405, StorageMath.NextGrowthMb(194_054, 10, percent: true));
            Assert.Equal(64, StorageMath.NextGrowthMb(62_008, 8192, percent: false));
            Assert.Equal(0, StorageMath.NextGrowthMb(500, 0, percent: false));
        }

        [Fact]
        public void A_stopped_agent_is_an_error()
        {
            var issues = ReplicationHealth.Agent("Log Reader agent", running: false, runStatus: 2, lastAt: Now.AddMinutes(-1), Now).ToList();
            Assert.Equal("error", ReplicationHealth.Worst(issues));
            Assert.Contains("not running", issues[0].Text);
        }

        [Fact]
        public void A_running_agent_that_reports_is_fine()
        {
            Assert.Empty(ReplicationHealth.Agent("Distribution agent", running: true, runStatus: 4, lastAt: Now.AddMinutes(-2), Now));
            // Running state unknown (no access to msdb): no complaint on that account.
            Assert.Empty(ReplicationHealth.Agent("Distribution agent", running: null, runStatus: 3, lastAt: Now.AddMinutes(-2), Now));
        }

        [Fact]
        public void A_failed_retrying_or_silent_agent_is_reported()
        {
            Assert.Equal("error", ReplicationHealth.Worst(ReplicationHealth.Agent("A", true, 6, Now, Now)));
            Assert.Equal("warning", ReplicationHealth.Worst(ReplicationHealth.Agent("A", true, 5, Now, Now)));
            var silent = ReplicationHealth.Agent("A", true, 3, Now.AddMinutes(-ReplicationThresholds.SilentAgentMinutes - 5), Now).ToList();
            Assert.Single(silent);
            Assert.Equal("warning", silent[0].Severity);
        }

        [Fact]
        public void Latency_and_backlog_thresholds()
        {
            Assert.Empty(ReplicationHealth.Link("A → B", 5_000, 0, 30, 30));
            Assert.Equal("warning", ReplicationHealth.Worst(ReplicationHealth.Link("A → B", ReplicationThresholds.LatencyWarningMs, 0, null, null)));
            Assert.Equal("error", ReplicationHealth.Worst(ReplicationHealth.Link("A → B", ReplicationThresholds.LatencyErrorMs, 0, null, null)));
            Assert.Equal("warning", ReplicationHealth.Worst(ReplicationHealth.Link("A → B", null, ReplicationThresholds.BacklogWarning, null, null)));
            Assert.Equal("error", ReplicationHealth.Worst(ReplicationHealth.Link("A → B", null, ReplicationThresholds.BacklogError, null, null)));
            Assert.Empty(ReplicationHealth.Link("A → B", null, null, null, null));
        }

        [Fact]
        public void A_stale_canary_at_the_subscriber_is_reported()
        {
            Assert.Equal("warning", ReplicationHealth.Worst(ReplicationHealth.Link("A → B", null, null, ReplicationThresholds.CanaryWarningSeconds, 20)));
            Assert.Equal("error", ReplicationHealth.Worst(ReplicationHealth.Link("A → B", null, null, ReplicationThresholds.CanaryErrorSeconds, 20)));
        }

        [Fact]
        public void A_stopped_canary_job_is_a_warning_not_a_stale_replica()
        {
            // Both sides are old: the job that writes the canary row stopped, replication itself may be fine.
            var issues = ReplicationHealth.Link("A → B", null, null, 3600, 3600).ToList();
            Assert.Single(issues);
            Assert.Equal("warning", issues[0].Severity);
            Assert.Contains("canary job has stopped", issues[0].Text);
        }

        [Theory]
        [InlineData(3L, "in progress")]
        [InlineData(4L, "idle")]
        [InlineData(6L, "failed")]
        [InlineData(null, "no history")]
        public void Run_status_words(long? status, string word) => Assert.Equal(word, ReplicationHealth.RunStatus(status));
    }
}
