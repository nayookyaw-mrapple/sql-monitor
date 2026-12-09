namespace API.Constants
{
    /// <summary>The values a request filter may carry. Anything else is refused with 400.</summary>
    public static class AllowedValues
    {
        /// <summary>Severity of an error.</summary>
        public static readonly string[] ErrorSeverities = { "error", "warning", "info" };

        /// <summary>Action of a history row.</summary>
        public static readonly string[] HistoryActions = { "INSERT", "UPDATE", "DELETE", "MERGE", "SELECT", "EXECUTE", "TRUNCATE", "DDL", "OTHER" };

        /// <summary>Kind of login of a history row.</summary>
        public static readonly string[] HistoryWhoTypes = { "agent", "user", "maui", "other" };

        /// <summary>Login failures: period in days.</summary>
        public static readonly int[] LoginFailureDays = { 1, 7, 30 };
    }

    /// <summary>Fixed text the login failure reader depends on.</summary>
    public static class LoginFailureLog
    {
        /// <summary>What a failed login's line in the SQL Server error log contains.</summary>
        public const string SearchText = "Login failed";
    }

    /// <summary>HTTP status codes that have no name in ASP.NET.</summary>
    public static class HttpStatus
    {
        /// <summary>The client closed the request before the answer was ready.</summary>
        public const int ClientClosedRequest = 499;
    }
}
