/* =====================================================================
   SQL Server migration: HQ-SQL-SITES-01  ->  MRA-SQL-MRAPPLE

   What this script does
     Part 1  Creates a linked server called MRA-SQL-MRAPPLE on this node,
             so four-part names like [MRA-SQL-MRAPPLE].[db].dbo.table work.
     Part 2  Updates the ServerName column in the three environment
             tables in MrApple from the old name to the new one.

   How to run
     - Needs sysadmin (linked servers are created in master).
     - Run this same script TWICE: once on MRA-SQL-PRD-01 and once on
       MRA-SQL-PRD-02. The order does not matter.
     - Connect to each node by its OWN name (MRA-SQL-PRD-01 / MRA-SQL-PRD-02).
       Do NOT connect through the listener MRA-SQL-MRAPPLE: it always
       sends you to the current primary, so you would run it on the same
       node twice and the other node would never get its linked server.
       That only shows up later, as error 7202 after a failover.
     - Why both nodes:
         Part 1 (linked server) is stored in master on each machine and
           is NOT copied between nodes, so each node needs it.
         Part 2 (table update) is stored in the MrApple database. It runs
           only on the primary and the availability group copies it to
           the other node. On the secondary the script prints "skipped".
     - To see which node you are on and whether it is the primary
       (1 = primary, 0 = secondary, NULL = MrApple is not in a group):
         SELECT @@SERVERNAME, sys.fn_hadr_is_primary_replica('MrApple');
     - Safe to re-run: nothing is changed twice.
     - If the linked server already exists but its connection test fails,
       drop it first (see "How to undo") and run the script again. The
       script does not overwrite an existing linked server.

   How to undo
     - Linked server (per node):
         EXEC master.dbo.sp_dropserver @server = N'MRA-SQL-MRAPPLE', @droplogins = 'droplogins';
     - Table data: run Part 2 again with @OldName and @NewName swapped.
   ===================================================================== */

SET NOCOUNT ON;

DECLARE @OldName sysname = N'HQ-SQL-SITES-01';
DECLARE @NewName sysname = N'MRA-SQL-MRAPPLE';

PRINT 'Running on node: ' + @@SERVERNAME;

/* ---------------------------------------------------------------------
   PART 1: linked server (per node, stored in master)
   --------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.servers WHERE name = @NewName)
BEGIN
    -- Register the listener name so SQL Server can resolve it in queries.
    -- If MSOLEDBSQL is not installed on this node, change it to SQLNCLI.
    --
    -- @provstr: the v19 driver encrypts by default and rejects the server
    -- certificate because it does not list the listener name
    -- ("SSL Provider: The target principal name is incorrect").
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

-- Confirm the link actually connects before changing any data.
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
   PART 2: environment tables (in the MrApple database, primary only)
   --------------------------------------------------------------------- */
IF ISNULL(sys.fn_hadr_is_primary_replica(N'MrApple'), 1) = 0
BEGIN
    PRINT 'Part 2: this node is the secondary, skipped. The update is done on the primary and synced here.';
    RETURN;
END;

-- Dynamic SQL so the script still compiles on a node where MrApple is not readable.
DECLARE @sql nvarchar(max) = N'
SET XACT_ABORT ON;
DECLARE @site int, @read int, @season int;

BEGIN TRANSACTION;

    -- Which server each site database lives on (expected: 11 rows)
    UPDATE MrApple.dbo.sw_Environment_Site_DBT
    SET    ServerName = @NewName
    WHERE  ServerName = @OldName;
    SET @site = @@ROWCOUNT;

    -- Which server each site is read from (expected: 11 rows)
    UPDATE MrApple.dbo.sw_Environment_Read_DBT
    SET    ServerName = @NewName
    WHERE  ServerName = @OldName;
    SET @read = @@ROWCOUNT;

    -- Which server each season lives on, 2023 onwards (expected: 60 rows).
    -- Older seasons point at HQ-SQL-ARCHIVE and are left alone.
    UPDATE MrApple.dbo.sw_Environment_Season_DBT
    SET    ServerName = @NewName
    WHERE  ServerName = @OldName;
    SET @season = @@ROWCOUNT;

    PRINT ''Part 2: rows updated - Site: ''   + CONVERT(varchar, @site)
        + '', Read: ''   + CONVERT(varchar, @read)
        + '', Season: '' + CONVERT(varchar, @season);

    -- Commit only if the counts are what we expect, or if there was
    -- nothing left to do (script already run). Otherwise undo everything.
    IF (@site = 11 AND @read = 11 AND @season = 60)
        OR (@site = 0 AND @read = 0 AND @season = 0)
    BEGIN
        COMMIT TRANSACTION;
        PRINT ''Part 2: committed.'';
    END
    ELSE
    BEGIN
        ROLLBACK TRANSACTION;
        PRINT ''Part 2: unexpected row counts (expected 11 / 11 / 60). ROLLED BACK, nothing changed.'';
    END;';

EXEC sp_executesql @sql,
     N'@OldName sysname, @NewName sysname',
     @OldName = @OldName, @NewName = @NewName;

/* ---------------------------------------------------------------------
   Final check: what the tables contain now
   --------------------------------------------------------------------- */
EXEC (N'
SELECT ''sw_Environment_Site_DBT''   AS table_name, ServerName, COUNT(*) AS row_count FROM MrApple.dbo.sw_Environment_Site_DBT   GROUP BY ServerName
UNION ALL
SELECT ''sw_Environment_Read_DBT'',   ServerName, COUNT(*) FROM MrApple.dbo.sw_Environment_Read_DBT   GROUP BY ServerName
UNION ALL
SELECT ''sw_Environment_Season_DBT'', ServerName, COUNT(*) FROM MrApple.dbo.sw_Environment_Season_DBT GROUP BY ServerName
ORDER BY 1, 2;');
