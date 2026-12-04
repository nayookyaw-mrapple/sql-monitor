/* =====================================================================
   SQL Server migration: HQ-SQL-SITES-01  ->  MRA-SQL-MRAPPLE

   What this script does
     Part 1  Creates a linked server called MRA-SQL-MRAPPLE on this node,
             so four-part names like [MRA-SQL-MRAPPLE].[db].dbo.table work.
     Part 2  Updates the ServerName column in the three environment
             tables in MrApple from the old name to the new one.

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
     - Table data: run Part 2 again with @OldName and @NewName swapped.
   ===================================================================== */

SET NOCOUNT ON;

DECLARE @OldName sysname = N'HQ-SQL-SITES-01';
DECLARE @NewName sysname = N'MRA-SQL-MRAPPLE';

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
IF EXISTS (SELECT 1 FROM sys.servers WHERE name = @NewName AND ISNULL(provider_string, N'') <> @ProvStr)
BEGIN
    EXEC master.dbo.sp_dropserver @server = @NewName, @droplogins = 'droplogins';
    PRINT 'Part 1: existing linked server had an older provider string; removed so it can be recreated.';
END;

IF NOT EXISTS (SELECT 1 FROM sys.servers WHERE name = @NewName)
BEGIN
    -- Register the listener name so SQL Server can resolve it in queries.
    -- If MSOLEDBSQL is not installed on this node, change it to SQLNCLI.
    EXEC master.dbo.sp_addlinkedserver
         @server     = @NewName,
         @srvproduct = N'',
         @provider   = N'MSOLEDBSQL',
         @datasrc    = @NewName,
         @provstr    = @ProvStr;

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
           WHERE  sv.name = @NewName AND sp.name = @AppLogin)
BEGIN
    EXEC master.dbo.sp_droplinkedsrvlogin @rmtsrvname = @NewName, @locallogin = @AppLogin;
    PRINT 'Part 1: earlier login mapping for ' + @AppLogin + ' removed.';
END;

BEGIN TRY
    EXEC master.dbo.sp_addlinkedsrvlogin
         @rmtsrvname  = @NewName,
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
    EXEC master.dbo.sp_testlinkedserver @NewName;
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
    + N'  DECLARE @n int; SELECT @n = COUNT(*) FROM ' + QUOTENAME(@NewName) + N'.master.sys.databases; '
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
    PRINT 'Check that @AppPassword is correct and that the login exists on ' + @NewName + '.';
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
