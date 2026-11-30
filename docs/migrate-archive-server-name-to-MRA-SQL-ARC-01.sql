/* =====================================================================
   SQL Server migration (archive): HQ-SQL-ARCHIVE  ->  MRA-SQL-ARC-01

   What this script does
     Part 1  Creates a linked server called MRA-SQL-ARC-01 on this node,
             so four-part names like [MRA-SQL-ARC-01].[db].dbo.table work.
     Part 2  Checks that every old-season database (2004-2022) listed in
             sw_Environment_Season_DBT really exists on MRA-SQL-ARC-01.
             If any is missing, the script stops and changes nothing.
     Part 3  Updates the ServerName column in sw_Environment_Season_DBT
             from HQ-SQL-ARCHIVE to MRA-SQL-ARC-01 (expected: 151 rows).

   Before you run
     - The DBA must have restored the season databases onto
       MRA-SQL-ARC-01. Part 2 checks this for you.
     - The logins that use MAUI (for example "maui") must exist on
       MRA-SQL-ARC-01 with read access to those databases, because the
       linked server connects as whoever runs the query.

   How to run
     - Needs sysadmin (linked servers are created in master).
     - Run this same script TWICE: once on MRA-SQL-PRD-01 and once on
       MRA-SQL-PRD-02. The order does not matter.
     - Connect to each node by its OWN name (MRA-SQL-PRD-01 / MRA-SQL-PRD-02).
       Do NOT connect through the listener MRA-SQL-MRAPPLE: it always
       sends you to the current primary, so the other node would never
       get its linked server.
     - Why both nodes:
         Part 1 (linked server) is stored in master on each machine and
           is NOT copied between nodes, so each node needs it.
         Part 3 (table update) is stored in the MrApple database. It runs
           only on the primary and the availability group copies it to
           the other node. On the secondary the script prints "skipped".
     - Safe to re-run: nothing is changed twice.
     - If the linked server already exists but its connection test fails,
       drop it first (see "How to undo") and run the script again.

   How to undo
     - Linked server (per node):
         EXEC master.dbo.sp_dropserver @server = N'MRA-SQL-ARC-01', @droplogins = 'droplogins';
     - Table data: run Part 3 again with @OldName and @NewName swapped.
       The old linked server HQ-SQL-ARCHIVE is NOT removed by this
       script, so switching back works as long as it still exists.
   ===================================================================== */

SET NOCOUNT ON;

DECLARE @OldName sysname = N'HQ-SQL-ARCHIVE';
DECLARE @NewName sysname = N'MRA-SQL-ARC-01';

PRINT 'Running on node: ' + @@SERVERNAME;

/* ---------------------------------------------------------------------
   PART 1: linked server (per node, stored in master)
   --------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.servers WHERE name = @NewName)
BEGIN
    -- Register the new archive server so SQL Server can resolve it in queries.
    -- If MSOLEDBSQL is not installed on this node, change it to SQLNCLI.
    --
    -- @provstr: the v19 driver encrypts by default and rejects a server
    -- certificate that does not match the name it connected to.
    -- TrustServerCertificate=Yes keeps the connection encrypted but skips
    -- that name check, the same as the applications' connection strings.
    EXEC master.dbo.sp_addlinkedserver
         @server     = @NewName,
         @srvproduct = N'',
         @provider   = N'MSOLEDBSQL',
         @datasrc    = @NewName,
         @provstr    = N'Encrypt=Mandatory;TrustServerCertificate=Yes;';

    -- Connect through the link as the same login that runs the query.
    -- No password is stored.
    EXEC master.dbo.sp_addlinkedsrvlogin
         @rmtsrvname = @NewName,
         @useself    = N'True';

    -- Allow reads/writes and stored procedure calls through the link.
    EXEC master.dbo.sp_serveroption @NewName, N'data access', N'true';
    EXEC master.dbo.sp_serveroption @NewName, N'rpc',         N'true';
    EXEC master.dbo.sp_serveroption @NewName, N'rpc out',     N'true';

    PRINT 'Part 1: linked server created.';
END
ELSE
    PRINT 'Part 1: linked server already exists, skipped.';

-- Confirm the link actually connects before going any further.
BEGIN TRY
    EXEC master.dbo.sp_testlinkedserver @NewName;
    PRINT 'Part 1: linked server connection test passed.';
END TRY
BEGIN CATCH
    PRINT 'Part 1: linked server connection test FAILED: ' + ERROR_MESSAGE();
    PRINT 'Stopping. No data has been changed.';
    RETURN;
END CATCH;

/* ---------------------------------------------------------------------
   PARTS 2 and 3 only run on the primary (MrApple is read-only elsewhere)
   --------------------------------------------------------------------- */
IF ISNULL(sys.fn_hadr_is_primary_replica(N'MrApple'), 1) = 0
BEGIN
    PRINT 'Parts 2-3: this node is the secondary, skipped. The update is done on the primary and synced here.';
    RETURN;
END;

/* ---------------------------------------------------------------------
   PART 2: are the season databases really on the new archive server?
   --------------------------------------------------------------------- */
-- List of databases that exist on the new archive server.
CREATE TABLE #ArchiveDatabases (name sysname COLLATE DATABASE_DEFAULT PRIMARY KEY);

DECLARE @remote nvarchar(max) =
    N'SELECT name FROM ' + QUOTENAME(@NewName) + N'.master.sys.databases';

BEGIN TRY
    INSERT INTO #ArchiveDatabases (name)
    EXEC sp_executesql @remote;
END TRY
BEGIN CATCH
    PRINT 'Part 2: could not read the database list from ' + @NewName + ': ' + ERROR_MESSAGE();
    PRINT 'Stopping. No data has been changed.';
    DROP TABLE #ArchiveDatabases;
    RETURN;
END CATCH;

-- Season rows still pointing at the old archive whose database is NOT
-- on the new archive server.
CREATE TABLE #Missing (Season int NULL, DBName sysname COLLATE DATABASE_DEFAULT);

DECLARE @check nvarchar(max) = N'
INSERT INTO #Missing (Season, DBName)
SELECT s.Season, s.DBName
FROM   MrApple.dbo.sw_Environment_Season_DBT s
WHERE  s.ServerName = @OldName
  AND  NOT EXISTS (SELECT 1 FROM #ArchiveDatabases a
                   WHERE a.name = s.DBName COLLATE DATABASE_DEFAULT);';

EXEC sp_executesql @check, N'@OldName sysname', @OldName = @OldName;

IF EXISTS (SELECT 1 FROM #Missing)
BEGIN
    DECLARE @missing int = (SELECT COUNT(*) FROM #Missing);
    PRINT 'Part 2: ' + CONVERT(varchar, @missing) + ' season database(s) are NOT on ' + @NewName + ' yet (listed in the Results tab).';
    PRINT 'Stopping. No data has been changed. Ask the DBA to restore them, then run this script again.';
    SELECT Season, DBName AS missing_on_new_archive FROM #Missing ORDER BY Season, DBName;
    DROP TABLE #Missing;
    DROP TABLE #ArchiveDatabases;
    RETURN;
END;

PRINT 'Part 2: all season databases were found on ' + @NewName + '.';
DROP TABLE #Missing;
DROP TABLE #ArchiveDatabases;

/* ---------------------------------------------------------------------
   PART 3: point the old seasons at the new archive server
   --------------------------------------------------------------------- */
-- Dynamic SQL so the script still compiles on a node where MrApple is not readable.
DECLARE @sql nvarchar(max) = N'
SET XACT_ABORT ON;
DECLARE @season int;

BEGIN TRANSACTION;

    -- Seasons 2004-2022 (expected: 151 rows).
    -- Seasons 2023 onwards point at MRA-SQL-MRAPPLE and are left alone.
    UPDATE MrApple.dbo.sw_Environment_Season_DBT
    SET    ServerName = @NewName
    WHERE  ServerName = @OldName;
    SET @season = @@ROWCOUNT;

    PRINT ''Part 3: rows updated - Season: '' + CONVERT(varchar, @season);

    -- Commit only if the count is what we expect, or if there was
    -- nothing left to do (script already run). Otherwise undo it.
    IF @season IN (151, 0)
    BEGIN
        COMMIT TRANSACTION;
        PRINT ''Part 3: committed.'';
    END
    ELSE
    BEGIN
        ROLLBACK TRANSACTION;
        PRINT ''Part 3: unexpected row count (expected 151). ROLLED BACK, nothing changed.'';
    END;';

EXEC sp_executesql @sql,
     N'@OldName sysname, @NewName sysname',
     @OldName = @OldName, @NewName = @NewName;

/* ---------------------------------------------------------------------
   Final check: what the season table contains now
   --------------------------------------------------------------------- */
EXEC (N'
SELECT ServerName, MIN(Season) AS first_season, MAX(Season) AS last_season, COUNT(*) AS row_count
FROM   MrApple.dbo.sw_Environment_Season_DBT
GROUP  BY ServerName
ORDER  BY first_season;');
