using System.Text.RegularExpressions;

namespace API.Constants
{
    /// <summary>The read-only guard: what a statement must not contain before it is sent to SQL Server.</summary>
    public static class GuardPatterns
    {
        /// <summary>
        /// Words that must never appear in SQL issued by this service. Every statement is built
        /// from fixed templates in this codebase, so this is a last line of defence that keeps the
        /// backend strictly read-only even though the DB login itself has write rights.
        /// </summary>
        public static readonly Regex Forbidden = new(
            @"\b(INSERT|UPDATE|DELETE|MERGE|DROP|ALTER|CREATE|TRUNCATE|EXEC|EXECUTE|GRANT|REVOKE|DENY|BACKUP|RESTORE|DBCC|SHUTDOWN|KILL|OPENROWSET|OPENQUERY|OPENDATASOURCE|BULK|INTO)\b",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>A [bracketed] name: taken out before the check, so a column called [Update] is not mistaken for a statement.</summary>
        public static readonly Regex Bracketed = new(@"\[[^\]]*\]", RegexOptions.Compiled);

        /// <summary>A 'quoted' string: taken out before the check, so text in a value is not mistaken for a statement.</summary>
        public static readonly Regex StringLiteral = new(@"'(?:[^']|'')*'", RegexOptions.Compiled);

        /// <summary>A statement the guard lets through must start with SELECT or WITH.</summary>
        public static readonly Regex StartsWithSelect = new(@"^\s*(SELECT|WITH)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    }

    /// <summary>Shapes of values the API accepts in a request or in server/.env.</summary>
    public static class RequestPatterns
    {
        /// <summary>A date the API accepts in ?from= and ?to=: YYYY-MM-DD, optionally with a time to the minute, second or millisecond.</summary>
        public static readonly Regex LocalDateTime = new(@"^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?)?$", RegexOptions.Compiled);

        /// <summary>A date with no time (YYYY-MM-DD).</summary>
        public static readonly Regex DateOnly = new(@"^\d{4}-\d{2}-\d{2}$", RegexOptions.Compiled);

        /// <summary>A date with a time to the minute (YYYY-MM-DDTHH:mm), as a date-time box in the browser sends it.</summary>
        public static readonly Regex DateMinute = new(@"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$", RegexOptions.Compiled);

        /// <summary>A whole or decimal number, in a table filter value.</summary>
        public static readonly Regex Number = new(@"^-?\d+(\.\d+)?$", RegexOptions.Compiled);

        /// <summary>One NAME=value line of server/.env.</summary>
        public static readonly Regex Line = new(
            @"^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*)?\s*$",
            RegexOptions.Compiled);
    }

    /// <summary>Names of tables, columns and security predicates the catalog recognises.</summary>
    public static class CatalogPatterns
    {
        /// <summary>The ending that marks a history table (ma_PalletHistoryT): removed to get the name of the table it records.</summary>
        public static readonly Regex HistorySuffix = new("_?HistoryT$", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>A security predicate that filters by season and site.</summary>
        public static readonly Regex RlsSeasonSite = new("Season_and_Site", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>A security predicate that filters by season only.</summary>
        public static readonly Regex RlsSeason = new(@"Predicate_Season\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>A security predicate that filters by site only.</summary>
        public static readonly Regex RlsSite = new(@"Predicate_Site\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>Columns a history table adds to the row it copies (who, when, what action): not part of the data that changed.</summary>
        public static readonly Regex AuditCols = new("^(History|Created|Modified|DateModified|CreateDate|RecordAction|Season$|SiteID$)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    }

    /// <summary>What an error message from SQL Server says when an error source cannot be read.</summary>
    public static class ErrorPatterns
    {
        /// <summary>SQL Server's message when an error source's table or column is not in this database.</summary>
        public static readonly Regex MissingMessage = new("invalid (object|column) name", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>SQL Server's message when the login may not read an error source.</summary>
        public static readonly Regex PermissionMessage = new("permission was denied|login failed|cannot open database", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>The T that ends a table name (ma_ApplicationErrorT), removed for display.</summary>
        public static readonly Regex TrailingT = new("T$", RegexOptions.Compiled);
    }

    /// <summary>How the history names the application a connection came from.</summary>
    public static class HistoryPatterns
    {
        /// <summary>A Kubernetes pod name: service, replica set hash, pod id, e.g. transfer-api-58b56785cc-hn82t.</summary>
        public static readonly Regex PodHost = new("^([a-z0-9][a-z0-9.-]*?)-[a-z0-9]{6,10}-[a-z0-9]{5}$", RegexOptions.Compiled);

        /// <summary>An application name that is really a list of settings, e.g. "siteId=3&amp;season=2026" or "SiteID=6".</summary>
        public static readonly Regex SettingsName = new(@"^[A-Za-z0-9_]+=[^&]*(&[A-Za-z0-9_]+=[^&]*)*$", RegexOptions.Compiled);

        /// <summary>A program name SQL Server Agent gives its sessions.</summary>
        public static readonly Regex SqlAgentProgram = new("^SQLAgent", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>SQL Server Agent's own service login.</summary>
        public static readonly Regex SqlAgentLogin = new("SQLSERVERAGENT", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>The App=… part of a program name written as settings (SiteID=2&amp;App=CARLA).</summary>
        public static readonly Regex NamedApp = new("(?:^|&)App=([^&]+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>Characters that have a meaning in LIKE and must be escaped in a search.</summary>
        public static readonly Regex LikeSpecial = new(@"[\\%_]", RegexOptions.Compiled);
    }

    /// <summary>Reading procedure names and file paths out of a SQL Agent job step command.</summary>
    public static class JobCommandPatterns
    {
        /// <summary>An object name of up to four parts, each plain or [bracketed].</summary>
        public const string Name = @"(?:\[[^\]]+\]|[A-Za-z_#][\w$#]*)(?:\.(?:\[[^\]]+\]|[A-Za-z_#][\w$#]*)?){0,3}";

        /// <summary>A -- comment to the end of the line.</summary>
        public static readonly Regex LineComment = new(@"--[^\r\n]*", RegexOptions.Compiled);

        /// <summary>A /* block comment */.</summary>
        public static readonly Regex BlockComment = new(@"/\*.*?\*/", RegexOptions.Compiled | RegexOptions.Singleline);

        /// <summary>EXEC or EXECUTE followed by a procedure name (after an optional @result =).</summary>
        public static readonly Regex Exec = new($@"\bEXEC(?:UTE)?\s+(?:@\w+\s*=\s*)?({Name})", RegexOptions.Compiled | RegexOptions.IgnoreCase);

        /// <summary>A command that is only a procedure name, with no EXEC in front.</summary>
        public static readonly Regex FirstWord = new($@"^({Name})(?=\s|;|$)", RegexOptions.Compiled);

        /// <summary>A run of spaces, tabs or line breaks, shown as one space.</summary>
        public static readonly Regex Spaces = new(@"\s+", RegexOptions.Compiled);

        /// <summary>A drive or network path inside double or single quotes (may hold spaces), then one without quotes.</summary>
        public static readonly Regex[] Paths =
        {
            new(@"""((?:[A-Za-z]:\\|\\\\\w)[^""\r\n]+)""", RegexOptions.Compiled),
            new(@"'((?:[A-Za-z]:\\|\\\\\w)[^'\r\n]+)'", RegexOptions.Compiled),
            new(@"(?<![\w""'\\])((?:[A-Za-z]:\\|\\\\\w)[^\s""'<>|*?;,]*)", RegexOptions.Compiled),
            new(@"(\\SSISDB\\[^""\r\n]+?\.dtsx)", RegexOptions.Compiled | RegexOptions.IgnoreCase),
        };
    }

    /// <summary>Reading a "Login failed" line of the SQL Server error log.</summary>
    public static class LoginFailurePatterns
    {
        /// <summary>The login in "Login failed for user '…'".</summary>
        public static readonly Regex LoginName = new(@"Login failed for user '([^']*)'", RegexOptions.Compiled);

        /// <summary>The client address in "[CLIENT: …]".</summary>
        public static readonly Regex Client = new(@"\[CLIENT:\s*([^\]]+)\]", RegexOptions.Compiled);

        /// <summary>The text after "Reason:".</summary>
        public static readonly Regex ReasonPart = new(@"Reason:\s*(.*)$", RegexOptions.Compiled | RegexOptions.Singleline);

        /// <summary>The database named in the reason (database '…').</summary>
        public static readonly Regex DatabaseName = new(@"database '([^']+)'", RegexOptions.Compiled);
    }

    /// <summary>Working out what a sampled statement does (its action and the tables it names) from its text.</summary>
    public static class SqlTextPatterns
    {
        /// <summary>A 'quoted' string: removed before looking for keywords.</summary>
        public static readonly Regex StringLiteral = new("'(?:[^']|'')*'", RegexOptions.Compiled);

        /// <summary>A -- comment to the end of the line: removed before looking for keywords.</summary>
        public static readonly Regex LineComment = new(@"--[^\r\n]*", RegexOptions.Compiled);

        /// <summary>A /* block comment */: removed before looking for keywords.</summary>
        public static readonly Regex BlockComment = new(@"/\*[\s\S]*?\*/", RegexOptions.Compiled);

        /// <summary>A statement that changes rows (UPDATE STATISTICS is not one).</summary>
        public static readonly Regex WriteKeyword = new(@"\b(INSERT|UPDATE(?!\s+STATISTICS)|DELETE|MERGE|TRUNCATE)\b", RegexOptions.Compiled);

        /// <summary>EXEC or EXECUTE.</summary>
        public static readonly Regex ExecKeyword = new(@"\bEXEC(UTE)?\b", RegexOptions.Compiled);

        /// <summary>A statement that creates, alters or drops an object.</summary>
        public static readonly Regex DdlKeyword = new(@"\b(CREATE|ALTER|DROP)\s+(TABLE|PROC|PROCEDURE|VIEW|FUNCTION|INDEX|TRIGGER|SCHEMA|DATABASE|TYPE|USER|LOGIN|ROLE)\b", RegexOptions.Compiled);

        /// <summary>SELECT.</summary>
        public static readonly Regex SelectKeyword = new(@"\bSELECT\b", RegexOptions.Compiled);

        /// <summary>A command name (from sys.dm_exec_requests) that is a schema change.</summary>
        public static readonly Regex DdlCommand = new(@"^(CREATE|ALTER|DROP)\b", RegexOptions.Compiled);

        /// <summary>An object name of up to four parts, each plain or [bracketed], spaces allowed around the dots.</summary>
        public const string Name = @"(?:\[[^\]]+\]|[#\w]+)(?:\s*\.\s*(?:\[[^\]]+\]|\w+)){0,3}";

        /// <summary>The table a statement writes to: the name after INSERT INTO, UPDATE, DELETE FROM, MERGE or TRUNCATE TABLE.</summary>
        public static readonly Regex WriteTarget = new(
            @"\b(?:INSERT\s+(?:INTO\s+)?|UPDATE\s+|DELETE\s+(?:FROM\s+)?|MERGE\s+(?:INTO\s+)?|TRUNCATE\s+TABLE\s+|INTO\s+)(" + Name + ")",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>Second group: the alias, when one follows ("FROM ma_Heatmap_BinT hm").</summary>
        public static readonly Regex ReadSource = new(
            @"\b(?:FROM|JOIN|APPLY|USING)\s+(" + Name + @")(?:\s+(?:AS\s+)?([A-Za-z_]\w*))?",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>The square brackets around a name, removed for display.</summary>
        public static readonly Regex Brackets = new(@"[\[\]]", RegexOptions.Compiled);

        /// <summary>Spaces around the dot between the parts of a name.</summary>
        public static readonly Regex DotSpaces = new(@"\s*\.\s*", RegexOptions.Compiled);

        /// <summary>Text that is only digits: not a table name.</summary>
        public static readonly Regex AllDigits = new(@"^\d+$", RegexOptions.Compiled);
    }

    /// <summary>Reading the program name of a SQL Agent session.</summary>
    public static class ActivityPatterns
    {
        /// <summary>The job id and step number in the program name of a SQL Agent session ("… Job 0x… : Step 3").</summary>
        public static readonly Regex JobStep = new(@"Job (0x[0-9A-F]{32}) : Step (\d+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>Who or what started a job run, in its outcome message ("The Job was invoked by User MRA\jane.doe.  The last step…").</summary>
        public static readonly Regex JobInvokedBy = new(@"The Job was invoked by (.+?)\.(?:\s+The |\s*$)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

        /// <summary>Who stopped a job run, in its outcome message ("…stopped prior to completion by User MRA\jane.doe.  The Job…").</summary>
        public static readonly Regex JobStoppedBy = new(@"stopped prior to completion by (.+?)\.(?:\s+The |\s*$)", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    }
}
