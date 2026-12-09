using API.Configuration;
using API.Constants;
using API.Services;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Configuration;
using Xunit;

namespace API.Tests
{
    /// <summary>How a sampled row gets its Result.</summary>
    public sealed class OutcomeTests : IDisposable
    {
        private static readonly DateTime Poll = new(2026, 12, 9, 12, 0, 0);

        private readonly string _dir = Path.Combine(Path.GetTempPath(), "sqlmonitor-tests-" + Guid.NewGuid().ToString("N"));
        private readonly HistoryStore _store;

        public OutcomeTests()
        {
            var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["DB_AUTH"] = "windows",
                ["DB_SERVERS"] = "SRV",
                ["HISTORY_DB_PATH"] = Path.Combine(_dir, "history.db"),
            }).Build();
            _store = new HistoryStore(new MonitorConfig(configuration));
        }

        public void Dispose()
        {
            _store.Dispose();
            SqliteConnection.ClearAllPools();
            try
            {
                Directory.Delete(_dir, recursive: true);
            }
            catch (IOException)
            {
                // left for the temp folder clean-up
            }
        }

        private static Dictionary<string, object?> Sampled(string capture, string lastSeen, string? job = null) => new()
        {
            ["capture"] = capture,
            ["lastSeen"] = lastSeen,
            ["jobName"] = job,
        };

        private void Save(string key, string at, string? job = null, long session = 77, string capture = "running", string? requestStart = null) =>
            _store.SaveSamples("SRV", new[]
            {
                new SampleRow
                {
                    Key = key, Capture = capture, SeenAt = at, Db = "MrApple", SessionId = session, RequestStart = requestStart,
                    Action = "UPDATE", Statement = "UPDATE dbo.ma_BinT SET a = 1", JobName = job,
                },
            });

        private static JobStepRun Run(long status, string job = "Build", long step = 1, string start = "2026-12-09 11:50:00", long seconds = 30) =>
            new(job, step, status, DateTime.Parse(start, System.Globalization.CultureInfo.InvariantCulture), seconds, "Executed as user: x. boom");

        [Theory]
        [InlineData("MrApple_HQ_Heatmap_Bin_Build · step 1", "MrApple_HQ_Heatmap_Bin_Build", 1)]
        [InlineData("Nightly · step 2 · step 12", "Nightly · step 2", 12)]
        public void Job_name_is_split_into_name_and_step(string text, string job, long step)
        {
            Assert.Equal((job, step), Outcomes.JobStep(text));
            Assert.Equal(text, Outcomes.JobName(job, step));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("No step here")]
        [InlineData("Job · step x")]
        public void Text_without_a_step_is_not_a_job(string? text)
        {
            Assert.Null(Outcomes.JobStep(text));
        }

        [Fact]
        public void Seen_in_the_newest_sample_is_running()
        {
            Assert.Equal(OutcomeKeys.Running, Outcomes.Unrecorded(Sampled("running", "2026-12-09 12:00:00.000"), Poll).Key);
        }

        [Fact]
        public void No_longer_seen_and_nothing_recorded_is_not_recorded()
        {
            var o = Outcomes.Unrecorded(Sampled("running", "2026-12-09 11:50:10.000"), Poll);
            Assert.Equal(OutcomeKeys.Unknown, o.Key);
            Assert.Equal("Not recorded", o.Label);
        }

        [Fact]
        public void A_finished_batch_is_never_running()
        {
            Assert.Equal(OutcomeKeys.Unknown, Outcomes.Unrecorded(Sampled("last", "2026-12-09 12:00:00.000"), Poll).Key);
        }

        [Fact]
        public void An_agent_row_without_a_result_says_why()
        {
            var o = Outcomes.Unrecorded(Sampled("running", "2026-12-09 11:50:10.000", "Build · step 1"), Poll);
            Assert.Equal(OutcomeKeys.Unknown, o.Key);
            Assert.Contains("SQL Agent job step", o.Detail);
        }

        [Theory]
        [InlineData(1, "ok", "Job step succeeded")]
        [InlineData(0, "failed", "Job step failed")]
        [InlineData(2, "warning", "Job step retried")]
        [InlineData(3, "warning", "Job step cancelled")]
        public void A_run_gives_its_outcome(long status, string key, string label)
        {
            var o = Outcomes.ForRun(Run(status));
            Assert.Equal(key, o.Key);
            Assert.Equal(label, o.Label);
            Assert.Equal(status != 1, o.Detail.Contains("boom"));
        }

        [Fact]
        public void A_row_seen_inside_a_run_is_given_its_outcome()
        {
            Save("k1", "2026-12-09 11:50:05.000", "Build · step 1");
            Save("k1", "2026-12-09 11:50:20.000", "Build · step 1");
            Assert.Equal(1, _store.ApplyJobOutcomes("SRV", new[] { Run(0) }));
            var row = _store.QuerySampled(new HistoryFilter { Server = "SRV", Page = 1, PageSize = 50 }).Rows.Single();
            Assert.Equal("failed", row["outcome"]);
            Assert.Equal("Job step failed", row["outcomeLabel"]);
            Assert.Contains("boom", (string)row["outcomeDetail"]!);
        }

        [Fact]
        public void Another_step_job_time_or_server_is_left_alone()
        {
            Save("k1", "2026-12-09 11:50:05.000", "Build · step 1");
            var changed = _store.ApplyJobOutcomes("SRV", new[]
            {
                Run(0, start: "2026-12-09 11:40:00"),
                Run(0, start: "2026-12-09 11:55:00"),
                Run(0, step: 2),
                Run(0, job: "Other"),
            });
            Assert.Equal(0, changed);
            Assert.Equal(0, _store.ApplyJobOutcomes("ELSEWHERE", new[] { Run(0) }));
            Assert.Null(_store.QuerySampled(new HistoryFilter { Server = "SRV", Page = 1, PageSize = 50 }).Rows.Single()["outcome"]);
        }

        [Fact]
        public void A_worse_outcome_replaces_a_better_one_and_not_the_other_way()
        {
            Save("k1", "2026-12-09 11:50:05.000", "Build · step 1");
            Assert.Equal(1, _store.ApplyJobOutcomes("SRV", new[] { Run(1) }));
            Assert.Equal(1, _store.ApplyJobOutcomes("SRV", new[] { Run(0) }));
            Assert.Equal(0, _store.ApplyJobOutcomes("SRV", new[] { Run(1), Run(2) }));
            Assert.Equal("failed", _store.QuerySampled(new HistoryFilter { Server = "SRV", Page = 1, PageSize = 50 }).Rows.Single()["outcome"]);
        }

        [Fact]
        public void The_victim_session_alive_at_the_deadlock_is_marked()
        {
            Save("victim", "2026-12-09 11:50:20.000", session: 77, requestStart: "2026-12-09 11:50:01.000");
            Save("other", "2026-12-09 11:50:20.000", session: 78);
            Save("earlier", "2026-12-09 11:40:00.000", session: 77);
            var victim = new DeadlockVictim(77, new DateTime(2026, 12, 9, 11, 50, 22), "MrApple.dbo.ma_BinT");
            Assert.Equal(1, _store.ApplyDeadlockVictim("SRV", victim, 5000));

            var failed = _store.QuerySampled(new HistoryFilter { Server = "SRV", Outcome = "failed", Page = 1, PageSize = 50 }).Rows.Single();
            Assert.Equal("Deadlock victim", failed["outcomeLabel"]);
            Assert.Contains("MrApple.dbo.ma_BinT", (string)failed["outcomeDetail"]!);
            Assert.Equal(2, _store.QuerySampled(new HistoryFilter { Server = "SRV", Outcome = "unknown", Page = 1, PageSize = 50 }).Total);
        }

        [Fact]
        public void The_position_in_the_agent_history_is_remembered()
        {
            Assert.Null(_store.GetJobOutcomePosition("SRV"));
            _store.SetJobOutcomePosition("SRV", 10);
            _store.SetJobOutcomePosition("SRV", 25);
            Assert.Equal(25, _store.GetJobOutcomePosition("SRV"));
        }
    }
}
