-- Site 10 (Sunfruit VPH): xmlSource and xmlToBeProcessed to the Sunfruit VPH share on MRA-SQL-PRD-01.
SET NOCOUNT ON;
SET XACT_ABORT ON;

EXEC sys.sp_set_session_context N'SiteID', 10;

BEGIN TRAN;

UPDATE dbo.xml_ControlT
SET xmlSource        = '\\mra-sql-prd-01\XML_MrApple_VPH_Sunfruit\XML_SOURCE',
    xmlToBeProcessed = '\\mra-sql-prd-01\XML_MrApple_VPH_Sunfruit\XML_TOBEPROCESSED'
WHERE SiteID = 10
  AND xmlSource IN ('E:\XML_MRAPPLE\XML_HQ_FILES', '\\mra-sql-prd-01\XML_MrApple_VPH_Sunfruit\XML_SOURCE')
  AND xmlToBeProcessed = '\\mra-sql-prd-01\XML_MrApple\XML_HQ_FILES\SF\XML_TOBEPROCESSED\';

IF @@ROWCOUNT = 1
BEGIN
    COMMIT;
    PRINT 'DONE: site 10 now points to the Sunfruit VPH share and the change is committed.';
END
ELSE
BEGIN
    ROLLBACK;
    PRINT 'NOTHING CHANGED: the site 10 row did not hold the expected old paths.';
END

SELECT SiteID, xmlSource, xmlToBeProcessed, ModifiedByUserName, ModifiedDateTime
FROM dbo.xml_ControlT;
