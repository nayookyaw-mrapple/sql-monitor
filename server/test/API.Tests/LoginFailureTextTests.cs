using API.Services;
using Xunit;

namespace API.Tests
{
    /// <summary>The error log lines here are the forms SQL Server writes for a failed login.</summary>
    public class LoginFailureTextTests
    {
        [Theory]
        [InlineData(
            "Login failed for user 'fivetran'. Reason: Failed to open the explicitly specified database 'MrApple'. [CLIENT: 192.168.10.28]",
            "fivetran", "database", "192.168.10.28", "MrApple", "Failed to open the explicitly specified database 'MrApple'.")]
        [InlineData(
            "Login failed for user 'SSRS_DB_USER'. Reason: Password did not match that for the login provided. [CLIENT: 10.0.0.5]",
            "SSRS_DB_USER", "password", "10.0.0.5", null, "Password did not match that for the login provided.")]
        [InlineData(
            "Login failed for user 'nobody'. Reason: Could not find a login matching the name provided. [CLIENT: <local machine>]",
            "nobody", "no-login", "<local machine>", null, "Could not find a login matching the name provided.")]
        [InlineData(
            "Login failed. The login is from an untrusted domain and cannot be used with Integrated authentication. [CLIENT: 10.0.0.9]",
            null, "untrusted", "10.0.0.9", null, "The login is from an untrusted domain and cannot be used with Integrated authentication.")]
        [InlineData(
            "Login failed for user ''. Reason: An attempt to login using SQL authentication failed. Server is configured for Integrated authentication only. [CLIENT: 10.0.0.9]",
            null, "sql-auth-off", "10.0.0.9", null, "An attempt to login using SQL authentication failed. Server is configured for Integrated authentication only.")]
        [InlineData(
            "Login failed for user 'MRA\\someone'. Reason: Login-based server access validation failed with an infrastructure error. Login lacks Connect SQL permission.",
            "MRA\\someone", "no-access", null, null, "Login-based server access validation failed with an infrastructure error. Login lacks Connect SQL permission.")]
        [InlineData(
            "Login failed for user 'fivetran'. Reason: Failed to open the database 'MrApple' configured in the session recovery object while recovering the connection. [CLIENT: 192.168.4.122]",
            "fivetran", "database", "192.168.4.122", "MrApple",
            "Failed to open the database 'MrApple' configured in the session recovery object while recovering the connection.")]
        [InlineData("Login failed for user 'app'. [CLIENT: 10.0.0.1]", "app", "other", "10.0.0.1", null, "No reason given.")]
        public void Error_log_line_is_split(string text, string? login, string kind, string? clientIp, string? database, string reason)
        {
            var line = LoginFailureText.Parse(text);
            Assert.Equal(login, line.Login);
            Assert.Equal(kind, line.Kind);
            Assert.Equal(clientIp, line.ClientIp);
            Assert.Equal(database, line.Database);
            Assert.Equal(reason, line.Reason);
        }

        [Fact]
        public void Offline_database_is_named_as_the_cause()
        {
            var line = LoginFailureText.Parse("Login failed for user 'fivetran'. Reason: Failed to open the explicitly specified database 'MrApple'. [CLIENT: 192.168.10.28]");
            var states = new Dictionary<string, DatabaseState>(StringComparer.OrdinalIgnoreCase)
            {
                ["mrapple"] = new("OFFLINE", "MULTI_USER", null, null),
            };
            var (cause, _) = LoginFailureText.Explain(line, "HQ-SQL-SITES-01", states);
            Assert.Equal("Database 'MrApple' is OFFLINE on HQ-SQL-SITES-01, so nobody can open it there.", cause);
        }

        [Fact]
        public void Missing_database_is_named_as_the_cause()
        {
            var line = LoginFailureText.Parse("Login failed for user 'app'. Reason: Failed to open the explicitly specified database 'Gone'.");
            var (cause, _) = LoginFailureText.Explain(line, "SRV", new Dictionary<string, DatabaseState>());
            Assert.Equal("Database 'Gone' does not exist on SRV.", cause);
        }

        [Fact]
        public void Secondary_copy_is_named_as_the_cause()
        {
            var line = LoginFailureText.Parse("Login failed for user 'app'. Reason: Failed to open the explicitly specified database 'MrApple'.");
            var states = new Dictionary<string, DatabaseState> { ["MrApple"] = new("ONLINE", "MULTI_USER", "SECONDARY", "NO") };
            var (cause, _) = LoginFailureText.Explain(line, "MRA-SQL-PRD-02", states);
            Assert.Equal("MRA-SQL-PRD-02 holds the secondary copy of 'MrApple', which does not accept connections.", cause);
        }

        [Fact]
        public void Online_database_points_at_the_login()
        {
            var line = LoginFailureText.Parse("Login failed for user 'app'. Reason: Failed to open the explicitly specified database 'MrApple'.");
            var states = new Dictionary<string, DatabaseState> { ["MrApple"] = new("ONLINE", "MULTI_USER", "PRIMARY", "NO") };
            var (cause, _) = LoginFailureText.Explain(line, "SRV", states);
            Assert.StartsWith("Database 'MrApple' is online on SRV, so the problem is login 'app' itself", cause);
        }
    }
}
