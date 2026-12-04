/* =====================================================================
   SQL Server migration: HQ-SQL-SITES-01  ->  MRA-SQL-MRAPPLE

   What this script does
     Part 1  Creates a linked server called MRA-SQL-MRAPPLE on this node,
             so four-part names like [MRA-SQL-MRAPPLE].[db].dbo.table work.
     Part 2  Updates the ServerName column in the three environment
             tables in MrApple to the PRIMARY NODE'S OWN NAME (for example
             MRA-SQL-PRD-01), NOT to the listener name MRA-SQL-MRAPPLE.

   Why the tables must NOT hold the listener name (found 2026-12-04)
     The first version of this script wrote MRA-SQL-MRAPPLE into the
     tables. That looked right, because MRA-SQL-MRAPPLE is the name the
     applications connect to, but it broke the stored procedures:
       - About 179 procedures (ma_User_Search, pp_Check_Run,
         ma_Get_Local_Pallet_From_Site, ...) read ServerName and DBName
         from these tables and build queries like
             [ServerName].[DBName].dbo.ma_Bin_ConsignmentT
       - Just before that they set the site with sp_set_session_context.
         Row-level security uses that Season / SiteID to decide which
         rows the session may see.
       - SQL Server only runs such a query inside the current session when
         ServerName is the machine's own name (@@SERVERNAME). The listener
         name is not the machine's own name, so SQL Server opens a SECOND
         connection through the linked server. That connection has no
         Season / SiteID, so row-level security returns zero rows.
       - No error is raised. Screens are simply empty. First seen as
         "No Rows To Show" in Bin Bucket in UAT.
     Measured on MRA-SQL-PRD-01, Whakatu, season 2026, as login maui:
         via [MRA-SQL-MRAPPLE].[REPL MrApple]   0 bin consignments
         via [MRA-SQL-PRD-01].[REPL MrApple]    5,052 bin consignments
     The data in place was corrected with
     ../update-environment-server-name-to-MRA-SQL-PRD-01.sql.

   Known limits of using the node name
     - It is only right while that node is the primary. After a failover
       to the other node, run this script again on the new primary (Part 2
       then rewrites the tables to that node's name). Until that is done
       the procedures fail on the new primary. A job that does this
       automatically after a failover is still to be agreed with the DBA.
     - Anything that reads ServerName from these tables to open its own
       connection gets the node name, not the listener.
     - The long-term fix is to stop using the server name in the
       procedures ([DBName].dbo.Table only), so the column stops mattering.
     - The application connection strings are a different matter: they
       must stay on the listener MRA-SQL-MRAPPLE.
     - Never put a node name in @ListenerName. Part 1 would then treat the
       server's own entry in sys.servers as a linked server to recreate
       and call sp_dropserver on it.

   Application login (why the password is needed)
     The linked server has a provider string (for the certificate check).
     SQL Server 2022/2025 then refuses non-sysadmin logins with "Error 7416:
     Access to the remote server is denied because no login-mapping exists"
     unless BOTH of these are in place:
       1. the provider string names a User ID, and
       2. the login has an explicit login mapping with its password.
     The MAUI services connect as "maui", which is not sysadmin, so Part 1
     sets up both for it.
       - Set @AppPassword below to the real password before running.
       - Do NOT commit this file with the real password in it.
       - The password is stored (encrypted) in the linked server. If the
         login's password changes later, run this script again on both
         nodes with the new password.
       - Other non-sysadmin logins that use these procedures need their own
         mapping: run the script again with @AppLogin / @AppPassword changed.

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
     - If the linked server already exists with older settings, the script
       removes and recreates it. Nothing else depends on it being kept.

   How to undo
     - Linked server (per node):
         EXEC master.dbo.sp_dropserver @server = N'MRA-SQL-MRAPPLE', @droplogins = 'droplogins';
     - Table data: update the three tables back to the old name by hand
       (see ../update-environment-server-name-to-MRA-SQL-PRD-01.sql for
       the pattern).
   ===================================================================== */

SET NOCOUNT ON;

-- Server name the tables held on the old server.
DECLARE @OldName      sysname = N'HQ-SQL-SITES-01';

-- Availability group listener. Used ONLY as the linked server name in Part 1.
-- It is NOT written into the tables: see "Why the tables must NOT hold the
-- listener name" in the header.
DECLARE @ListenerName sysname = N'MRA-SQL-MRAPPLE';

-- This node's own name. Part 2 runs only on the primary, so this is the
-- primary's name, and it is the value written into the tables.
DECLARE @NodeName     sysname = @@SERVERNAME;

-- Both nodes of the availability group. Needed so a run after a failover
-- can change rows that still hold the other node's name.
DECLARE @Node1        sysname = N'MRA-SQL-PRD-01';
DECLARE @Node2        sysname = N'MRA-SQL-PRD-02';

IF @ListenerName = @NodeName
BEGIN
    PRINT '@ListenerName must be the listener, not this node''s own name (' + @NodeName + ').';
    PRINT 'Stopping. Nothing has been changed.';
    RETURN;
END;

-- Application login that must be able to use the linked server.
DECLARE @AppLogin    sysname       = N'maui';
DECLARE @AppPassword nvarchar(128) = N'PUT-PASSWORD-HERE';

-- Safety: if this window was left running as another login by an earlier,
-- interrupted run (EXECUTE AS without REVERT), switch back to your own login.
IF SUSER_SNAME() <> ORIGINAL_LOGIN()
BEGIN
    PRINT 'This window was still running as ' + SUSER_SNAME() + ' from an earlier run. Switching back to ' + ORIGINAL_LOGIN() + '.';
    REVERT;
END;

PRINT 'Running on node: ' + @@SERVERNAME + '   as login: ' + SUSER_SNAME();

-- Creating linked servers and login mappings needs sysadmin. Without it the
-- steps below fail part-way, so check first and stop before changing anything.
IF IS_SRVROLEMEMBER('sysadmin') <> 1
BEGIN
    PRINT 'The login ' + SUSER_SNAME() + ' is not a sysadmin on this server.';
    PRINT 'Connect with a sysadmin login (not the application login) and run the script again, or ask the DBA to run it.';
    PRINT 'Stopping. Nothing has been changed.';
    RETURN;
END;

IF @AppPassword = N'PUT-PASSWORD-HERE'
BEGIN
    PRINT 'Set @AppPassword at the top of this script to the real ' + @AppLogin + ' password first.';
    PRINT 'Stopping. Nothing has been changed.';
    RETURN;
END;

/* ---------------------------------------------------------------------
   PART 1: linked server (per node, stored in master)
   --------------------------------------------------------------------- */
-- Provider string for the linked server.
--   Encrypt / TrustServerCertificate: the v19 driver encrypts by default and
--     rejects a server certificate that does not match the name it connected
--     to. This keeps the connection encrypted but skips that name check.
--   User ID: on SQL Server 2022/2025 a linked server that has a provider
--     string is refused for non-sysadmin logins (error 7416) unless the
--     provider string names a User ID. The password is NOT put here; it comes
--     from the login mapping further down. Proven with test-linked-server-login.sql.
DECLARE @ProvStr nvarchar(400) =
    N'Encrypt=Mandatory;TrustServerCertificate=Yes;User ID=' + @AppLogin + N';';

-- A linked server made by an earlier version of this script has a different
-- provider string. It cannot be edited in place, so remove it and let the
-- block below create it again. Its login mappings are removed with it.
IF EXISTS (SELECT 1 FROM sys.servers WHERE name = @ListenerName AND ISNULL(provider_string, N'') <> @ProvStr)
BEGIN
    EXEC master.dbo.sp_dropserver @server = @ListenerName, @droplogins = 'droplogins';
    PRINT 'Part 1: existing linked server had an older provider string; removed so it can be recreated.';
END;

IF NOT EXISTS (SELECT 1 FROM sys.servers WHERE name = @ListenerName)
BEGIN
    -- Register the listener name so SQL Server can resolve it in queries.
    -- If MSOLEDBSQL is not installed on this node, change it to SQLNCLI.
    EXEC master.dbo.sp_addlinkedserver
         @server     = @ListenerName,
         @srvproduct = N'',
         @provider   = N'MSOLEDBSQL',
         @datasrc    = @ListenerName,
         @provstr    = @ProvStr;

    -- Connect through the link as the same login that runs the query.
    -- No password is stored.
    EXEC master.dbo.sp_addlinkedsrvlogin
         @rmtsrvname = @ListenerName,
         @useself    = N'True';

    -- Allow reads/writes and stored procedure calls through the link.
    EXEC master.dbo.sp_serveroption @ListenerName, N'data access', N'true';
    EXEC master.dbo.sp_serveroption @ListenerName, N'rpc',         N'true';
    EXEC master.dbo.sp_serveroption @ListenerName, N'rpc out',     N'true';

    PRINT 'Part 1: linked server created.';
END
ELSE
    PRINT 'Part 1: linked server already exists with the right settings, skipped.';

-- Explicit login mapping for the application login (see "Application login"
-- in the header). Done on every run, so it also repairs a linked server that
-- was created before this step existed, and picks up a changed password.

-- The application login must exist on THIS node. Logins are stored per node
-- and are not copied by the availability group.
IF SUSER_ID(@AppLogin) IS NULL
BEGIN
    PRINT 'Part 1: the login ' + @AppLogin + ' does not exist on ' + @@SERVERNAME + '.';
    PRINT 'Ask the DBA to create it here (same password and SID as on the other node), then run this script again.';
    PRINT 'Stopping. No data has been changed.';
    RETURN;
END;

-- Remove an earlier mapping for this login, but only if there is one.
IF EXISTS (SELECT 1
           FROM   sys.linked_logins     ll
           JOIN   sys.servers           sv ON sv.server_id    = ll.server_id
           JOIN   sys.server_principals sp ON sp.principal_id = ll.local_principal_id
           WHERE  sv.name = @ListenerName AND sp.name = @AppLogin)
BEGIN
    EXEC master.dbo.sp_droplinkedsrvlogin @rmtsrvname = @ListenerName, @locallogin = @AppLogin;
    PRINT 'Part 1: earlier login mapping for ' + @AppLogin + ' removed.';
END;

BEGIN TRY
    EXEC master.dbo.sp_addlinkedsrvlogin
         @rmtsrvname  = @ListenerName,
         @useself     = N'False',
         @locallogin  = @AppLogin,
         @rmtuser     = @AppLogin,
         @rmtpassword = @AppPassword;

    PRINT 'Part 1: login mapping set for ' + @AppLogin + '.';
END TRY
BEGIN CATCH
    PRINT 'Part 1: could NOT set the login mapping for ' + @AppLogin + ': ' + ERROR_MESSAGE();
    PRINT 'Stopping. No data has been changed.';
    RETURN;
END CATCH;

-- Check the link as the person running this script. This is information only
-- and does NOT stop the script: with a Windows login it fails with
-- "Login failed for user 'NT AUTHORITY\ANONYMOUS LOGON'" whenever the linked
-- server points at a different machine (for example on the secondary node),
-- because Windows cannot pass your sign-in on to a second server. That does
-- not affect the application login, which is tested next and is what matters.
BEGIN TRY
    EXEC master.dbo.sp_testlinkedserver @ListenerName;
    PRINT 'Part 1: linked server connection test as ' + SUSER_SNAME() + ' passed.';
END TRY
BEGIN CATCH
    PRINT 'Part 1: note - connection test as ' + SUSER_SNAME() + ' did not pass: ' + ERROR_MESSAGE();
    PRINT '        Carrying on: the application login is tested next and is the one that matters.';
END CATCH;

-- Confirm it also works for the application login. The test above only proves
-- it works for whoever runs this script (a sysadmin), which is not enough.
DECLARE @appTest nvarchar(max) =
      N'EXECUTE AS LOGIN = ' + QUOTENAME(@AppLogin, '''') + N'; '
    + N'BEGIN TRY '
    + N'  DECLARE @n int; SELECT @n = COUNT(*) FROM ' + QUOTENAME(@ListenerName) + N'.master.sys.databases; '
    + N'  REVERT; '
    + N'END TRY '
    + N'BEGIN CATCH '
    + N'  REVERT; '      -- always switch back to the original login, even on error
    + N'  THROW; '
    + N'END CATCH;';
BEGIN TRY
    EXEC sp_executesql @appTest;
    PRINT 'Part 1: linked server works for login ' + @AppLogin + '.';
END TRY
BEGIN CATCH
    PRINT 'Part 1: linked server does NOT work for login ' + @AppLogin + ': ' + ERROR_MESSAGE();
    PRINT 'Check that @AppPassword is correct and that the login exists on ' + @ListenerName + '.';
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

-- Rows are changed to this node's own name (@NodeName) when they currently hold
-- the old server name, the listener name, or the other node's name (after a
-- failover). Rows that point at an archive server are left alone.
-- Dynamic SQL so the script still compiles on a node where MrApple is not readable.
DECLARE @sql nvarchar(max) = N'
SET XACT_ABORT ON;
DECLARE @site int, @read int, @season int;

BEGIN TRANSACTION;

    -- Which server each site database lives on (expected: 11 rows)
    UPDATE MrApple.dbo.sw_Environment_Site_DBT
    SET    ServerName = @NodeName
    WHERE  ServerName IN (@OldName, @ListenerName, @Node1, @Node2)
      AND  ServerName <> @NodeName;
    SET @site = @@ROWCOUNT;

    -- Which server each site is read from (expected: 11 rows)
    UPDATE MrApple.dbo.sw_Environment_Read_DBT
    SET    ServerName = @NodeName
    WHERE  ServerName IN (@OldName, @ListenerName, @Node1, @Node2)
      AND  ServerName <> @NodeName;
    SET @read = @@ROWCOUNT;

    -- Which server each season lives on, 2023 onwards (expected: 60 rows).
    -- Older seasons point at HQ-SQL-ARCHIVE and are left alone.
    UPDATE MrApple.dbo.sw_Environment_Season_DBT
    SET    ServerName = @NodeName
    WHERE  ServerName IN (@OldName, @ListenerName, @Node1, @Node2)
      AND  ServerName <> @NodeName;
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
     N'@OldName sysname, @ListenerName sysname, @Node1 sysname, @Node2 sysname, @NodeName sysname',
     @OldName = @OldName, @ListenerName = @ListenerName,
     @Node1 = @Node1, @Node2 = @Node2, @NodeName = @NodeName;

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
