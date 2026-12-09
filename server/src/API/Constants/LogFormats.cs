namespace API.Constants
{
    /// <summary>How log lines look, and how the log files are named.</summary>
    public static class LogFormats
    {
        /// <summary>LOG_PATH value that turns the log files off.</summary>
        public const string Off = "off";

        /// <summary>Name of the log files; the day is added before the extension (monitor-20261210.txt).</summary>
        public const string FileName = "monitor-.txt";

        /// <summary>A line in the console: time, level, message. Colours come from the console theme.</summary>
        public const string Console = "[{Timestamp:HH:mm:ss} {Level:u3}] {Message:lj}{NewLine}{Exception}";

        /// <summary>A line in a log file: full date and time, level, where it came from, message.</summary>
        public const string File = "{Timestamp:yyyy-MM-dd HH:mm:ss.fff zzz} [{Level:u3}] {SourceContext} {Message:lj}{NewLine}{Exception}";
    }
}
