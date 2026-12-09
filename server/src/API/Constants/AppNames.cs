namespace API.Constants
{
    /// <summary>Names the application goes by.</summary>
    public static class AppNames
    {
        /// <summary>The API, in its logs and on the Swagger page.</summary>
        public const string Api = "SQL.Monitor.API";

        /// <summary>Application name of the monitor's own SQL connections (the sampler leaves these out).</summary>
        public const string SqlClient = "SQL Monitor (read-only)";

        /// <summary>Name of the CORS policy.</summary>
        public const string CorsPolicy = "CorsPolicy";
    }
}
