/* =====================================================================
   TEST ONLY - does adding "User ID" to the provider string fix error 7416?

   Background
     The real linked server MRA-SQL-MRAPPLE has a login mapping for maui,
     but maui still gets "Error 7416: Access to the remote server is denied
     because no login-mapping exists". On SQL Server 2022/2025 a linked
     server with a provider string is refused for non-sysadmin logins unless
     the provider string itself names a User ID.

   What this script does
     1. Creates a TEMPORARY linked server called LINKTEST-MRAPPLE that points
        at MRA-SQL-MRAPPLE, with "User ID=<login>" in the provider string.
     2. Tests it as you (sysadmin) and as the application login.
     3. Drops the temporary linked server again.
     It does not touch the real linked server or any data.

   How to run
     - On MRA-SQL-PRD-01, connected by its own name, as a sysadmin.
     - Set @AppPassword to the real password first. Do NOT save or commit
       this file with the real password in it.
   ===================================================================== */

SET NOCOUNT ON;

DECLARE @TestName    sysname       = N'LINKTEST-MRAPPLE';
DECLARE @Target      sysname       = N'MRA-SQL-MRAPPLE';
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

IF IS_SRVROLEMEMBER('sysadmin') <> 1
BEGIN
    PRINT 'This login is not a sysadmin here. Stopping. Nothing has been changed.';
    RETURN;
END;
IF @AppPassword = N'PUT-PASSWORD-HERE'
BEGIN
    PRINT 'Set @AppPassword at the top of this script first. Stopping. Nothing has been changed.';
    RETURN;
END;

-- Start clean if an earlier test run was interrupted.
IF EXISTS (SELECT 1 FROM sys.servers WHERE name = @TestName)
    EXEC master.dbo.sp_dropserver @server = @TestName, @droplogins = 'droplogins';

-- The only difference from the real linked server: "User ID=<login>" in the provider string.
DECLARE @provstr nvarchar(400) =
    N'Encrypt=Mandatory;TrustServerCertificate=Yes;User ID=' + @AppLogin + N';';

EXEC master.dbo.sp_addlinkedserver
     @server     = @TestName,
     @srvproduct = N'',
     @provider   = N'MSOLEDBSQL',
     @datasrc    = @Target,
     @provstr    = @provstr;

-- Application login connects to the other side as itself, with its password.
EXEC master.dbo.sp_addlinkedsrvlogin
     @rmtsrvname  = @TestName,
     @useself     = N'False',
     @locallogin  = @AppLogin,
     @rmtuser     = @AppLogin,
     @rmtpassword = @AppPassword;

EXEC master.dbo.sp_serveroption @TestName, N'data access', N'true';

PRINT 'Temporary linked server ' + @TestName + ' created with provider string: ' + @provstr;
PRINT '';

-- Test 1: as the person running this script (sysadmin).
DECLARE @sql nvarchar(max) =
    N'DECLARE @n int; SELECT @n = COUNT(*) FROM ' + QUOTENAME(@TestName) + N'.master.sys.databases;';
BEGIN TRY
    EXEC sp_executesql @sql;
    PRINT 'TEST 1 (as ' + SUSER_SNAME() + ', sysadmin): OK';
END TRY
BEGIN CATCH
    PRINT 'TEST 1 (as ' + SUSER_SNAME() + ', sysadmin): FAILED - ' + ERROR_MESSAGE();
END CATCH;

-- Test 2: as the application login. This is the one that matters.
DECLARE @appSql nvarchar(max) =
      N'EXECUTE AS LOGIN = ' + QUOTENAME(@AppLogin, '''') + N'; '
    + N'BEGIN TRY '
    + N'  DECLARE @n int; SELECT @n = COUNT(*) FROM ' + QUOTENAME(@TestName) + N'.[MrApple].dbo.sw_Environment_Site_DBT; '
    + N'  REVERT; '
    + N'END TRY '
    + N'BEGIN CATCH '
    + N'  REVERT; '      -- always switch back to the original login, even on error
    + N'  THROW; '
    + N'END CATCH;';
BEGIN TRY
    EXEC sp_executesql @appSql;
    PRINT 'TEST 2 (as ' + @AppLogin + ', not sysadmin): OK  <-- the fix works';
END TRY
BEGIN CATCH
    PRINT 'TEST 2 (as ' + @AppLogin + ', not sysadmin): FAILED - ' + ERROR_MESSAGE();
END CATCH;

-- Clean up: remove the temporary linked server.
EXEC master.dbo.sp_dropserver @server = @TestName, @droplogins = 'droplogins';
PRINT '';
PRINT 'Temporary linked server removed. Nothing else was changed.';
