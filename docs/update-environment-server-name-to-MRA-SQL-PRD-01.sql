/* =====================================================================
   Environment tables: ServerName  MRA-SQL-MRAPPLE  ->  MRA-SQL-PRD-01

   Why
     MRA-SQL-MRAPPLE is the availability group listener. Stored procedures
     such as ma_User_Search build queries like
         [ServerName].[DBName].dbo.ma_Bin_ConsignmentT
     from these tables. With the listener name SQL Server goes through the
     linked server on a second connection that has no Season / SiteID
     session context, so row-level security returns zero rows (for example
     an empty Bin Bucket). With the node's own name the query runs locally
     and the session context is kept.

   What this script does
     Updates the ServerName column in the three environment tables in
     MrApple. Nothing else. It does NOT touch linked servers.

   How to run
     - Run on the primary node. The availability group copies the change
       to the other node.
     - Commits only if the row counts are 11 / 11 / 60; otherwise it rolls
       back and nothing is changed.

   Important
     - The full background is in the header of
       references/migrate-server-name-to-MRA-SQL-MRAPPLE.sql. That script
       has since been changed to write the node name as well. Never put a
       node name in its @ListenerName: Part 1 would treat the server's own
       entry as a linked server to recreate and call sp_dropserver on it.
     - This value is only right while MRA-SQL-PRD-01 is the primary. After
       a failover to MRA-SQL-PRD-02 the tables must be updated to that
       name.

   How to undo
     Run this script again with @OldName and @NewName swapped.
   ===================================================================== */

SET NOCOUNT ON;
SET XACT_ABORT ON;
DECLARE @OldName sysname = N'HQ-SQL-SITES-01';
DECLARE @NewName sysname = N'MRA-SQL-PRD-01';
DECLARE @site int, @read int, @season int;

BEGIN TRANSACTION;

    UPDATE MrApple.dbo.sw_Environment_Site_DBT   SET ServerName = @NewName WHERE ServerName = @OldName;
    SET @site = @@ROWCOUNT;

    UPDATE MrApple.dbo.sw_Environment_Read_DBT   SET ServerName = @NewName WHERE ServerName = @OldName;
    SET @read = @@ROWCOUNT;

    UPDATE MrApple.dbo.sw_Environment_Season_DBT SET ServerName = @NewName WHERE ServerName = @OldName;
    SET @season = @@ROWCOUNT;

    PRINT 'Site: ' + CONVERT(varchar, @site) + ', Read: ' + CONVERT(varchar, @read) + ', Season: ' + CONVERT(varchar, @season);

    IF (@site = 11 AND @read = 11 AND @season = 60)
    BEGIN
        COMMIT TRANSACTION;
        PRINT 'Committed.';
    END
    ELSE
    BEGIN
        ROLLBACK TRANSACTION;
        PRINT 'Unexpected row counts (expected 11 / 11 / 60). Rolled back, nothing changed.';
    END;

-- Final check: what the tables contain now
SELECT 'sw_Environment_Site_DBT'   AS table_name, ServerName, COUNT(*) AS row_count FROM MrApple.dbo.sw_Environment_Site_DBT   GROUP BY ServerName
UNION ALL
SELECT 'sw_Environment_Read_DBT',   ServerName, COUNT(*) FROM MrApple.dbo.sw_Environment_Read_DBT   GROUP BY ServerName
UNION ALL
SELECT 'sw_Environment_Season_DBT', ServerName, COUNT(*) FROM MrApple.dbo.sw_Environment_Season_DBT GROUP BY ServerName
ORDER BY 1, 2;
