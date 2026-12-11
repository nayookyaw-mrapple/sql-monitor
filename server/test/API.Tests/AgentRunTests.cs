using API.Services;
using Xunit;

namespace API.Tests
{
    /// <summary>The "last run" columns SQL Server Agent keeps on a job and on each step.</summary>
    public class AgentRunTests
    {
        [Fact]
        public void A_run_date_and_time_become_a_time()
        {
            Assert.Equal(new DateTime(2026, 12, 7, 15, 5, 42), AgentRun.Time(20261207, 150542));
            Assert.Equal(new DateTime(2026, 12, 11, 0, 4, 0), AgentRun.Time(20261211, 400)); // 00:04:00 is stored as 400
            Assert.Equal(new DateTime(2026, 1, 2), AgentRun.Time(20260102L, null));
        }

        [Fact]
        public void No_run_gives_no_time()
        {
            Assert.Null(AgentRun.Time(0, 0));
            Assert.Null(AgentRun.Time(null, 150542));
            Assert.Null(AgentRun.Time(20261341, 0)); // not a date
        }

        [Theory]
        [InlineData(0, 0L)]
        [InlineData(6, 6L)]
        [InlineData(322, 202L)]
        [InlineData(10000, 3600L)]
        [InlineData(1250000, 450000L)] // 125 hours
        [InlineData(null, 0L)]
        public void A_duration_is_given_in_seconds(int? duration, long seconds) => Assert.Equal(seconds, AgentRun.Seconds(duration));

        [Theory]
        [InlineData(0, "failed")]
        [InlineData(1, "succeeded")]
        [InlineData(2, "retry")]
        [InlineData(3, "cancelled")]
        [InlineData(5, null)]
        [InlineData(null, null)]
        public void Outcomes_in_words(int? outcome, string? word) => Assert.Equal(word, AgentRun.Outcome(outcome));

        [Theory]
        [InlineData(@"The job succeeded.  The Job was invoked by User MRA\phil.dsl.  The last step to run was step 21 (HQ - Export).  The job was requested to start at step 1 (HQ - Load).", @"User MRA\phil.dsl", @"MRA\phil.dsl", null)]
        [InlineData("The job failed.  The Job was invoked by Schedule 73 (Every 5 minutes).  The last step to run was step 1 (HQ - FileLoadSOH).", "Schedule 73 (Every 5 minutes)", null, null)]
        [InlineData(@"The job was stopped prior to completion by User MRA\phil.dsl.  The Job was invoked by Start Sequence 0.  The last step to run was step 1 (Run agent.).", "Start Sequence 0", null, @"MRA\phil.dsl")]
        [InlineData(@"The job was stopped prior to completion by User MRA\phil.dsl.  The Job was invoked by User sa.  The last step to run was step 2 (Run agent.).", "User sa", "sa", @"MRA\phil.dsl")]
        [InlineData("The Job was invoked by User sa.", "User sa", "sa", null)]
        [InlineData("Something else entirely.", null, null, null)]
        [InlineData(null, null, null, null)]
        public void Who_started_and_stopped_a_run_is_read_from_its_message(string? message, string? startedBy, string? startedByPerson, string? stoppedByPerson)
        {
            Assert.Equal(startedBy, AgentRun.StartedBy(message));
            Assert.Equal(startedByPerson, AgentRun.Person(AgentRun.StartedBy(message)));
            Assert.Equal(stoppedByPerson, AgentRun.Person(AgentRun.StoppedBy(message)));
        }
    }
}
