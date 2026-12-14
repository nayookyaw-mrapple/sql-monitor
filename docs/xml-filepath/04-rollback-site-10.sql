-- ROLLBACK for site 10 (Sunfruit VPH): puts xmlSource and xmlToBeProcessed back to the values held before the fix.
SET NOCOUNT ON;
SET XACT_ABORT ON;

EXEC sys.sp_set_session_context N'SiteID', 10;

BEGIN TRAN;

UPDATE dbo.xml_ControlT
SET xmlSource        = 'E:\XML_MRAPPLE\XML_HQ_FILES',
    xmlToBeProcessed = '\\mra-sql-prd-01\XML_MrApple\XML_HQ_FILES\SF\XML_TOBEPROCESSED\'
WHERE SiteID = 10
  AND xmlSource        = '\\mra-sql-prd-01\XML_MrApple_VPH_Sunfruit\XML_SOURCE'
  AND xmlToBeProcessed = '\\mra-sql-prd-01\XML_MrApple_VPH_Sunfruit\XML_TOBEPROCESSED';

IF @@ROWCOUNT = 1
BEGIN
    COMMIT;
    PRINT 'DONE: site 10 put back to the old paths and committed.';
END
ELSE
BEGIN
    ROLLBACK;
    PRINT 'NOTHING CHANGED: the site 10 row did not hold the new paths.';
END

SELECT SiteID, xmlSource, xmlToBeProcessed, ModifiedByUserName, ModifiedDateTime
FROM dbo.xml_ControlT;
