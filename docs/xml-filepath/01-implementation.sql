SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @new TABLE (SiteID int PRIMARY KEY, NewSource varchar(200), NewToBeProcessed varchar(200));
INSERT @new VALUES
 (2,  '\\mra-sql-prd-01\XML_MrApple_Whakatu\XML_SOURCE',                  '\\mra-sql-prd-01\XML_MrApple_Whakatu\XML_TOBEPROCESSED'),
 (3,  '\\mra-sql-prd-01\XML_MrApple_Hastings\XML_SOURCE',                 '\\mra-sql-prd-01\XML_MrApple_Hastings\XML_TOBEPROCESSED'),
 (4,  '\\mra-sql-prd-01\XML_MrApple_Longview\XML_SOURCE',                 '\\mra-sql-prd-01\XML_MrApple_Longview\XML_TOBEPROCESSED'),
 (5,  '\\mra-sql-prd-01\XML_MrApple_Henderson\XML_SOURCE',                '\\mra-sql-prd-01\XML_MrApple_Henderson\XML_TOBEPROCESSED'),
 (6,  '\\mra-sql-prd-01\XML_MrApple_Hill\XML_SOURCE',                     '\\mra-sql-prd-01\XML_MrApple_Hill\XML_TOBEPROCESSED'),
 (7,  '\\mra-sql-prd-01\XML_MrApple_Kirkwood\XML_SOURCE',                 '\\mra-sql-prd-01\XML_MrApple_Kirkwood\XML_TOBEPROCESSED'),
 (8,  '\\mra-sql-prd-01\XML_MrApple_Waipawa\XML_SOURCE',                  '\\mra-sql-prd-01\XML_MrApple_Waipawa\XML_TOBEPROCESSED'),
 (9,  '\\mra-sql-prd-01\XML_MrApple_HavelockNorth\XML_SOURCE',            '\\mra-sql-prd-01\XML_MrApple_HavelockNorth\XML_TOBEPROCESSED'),
 (11, '\\mra-sql-prd-01\XML_MrApple_Whakatu_Pallet_Coldstore\XML_SOURCE', '\\mra-sql-prd-01\XML_MrApple_Whakatu_Pallet_Coldstore\XML_TOBEPROCESSED');

DECLARE @id int, @src varchar(200), @tbp varchar(200), @rows int, @done int = 0;

BEGIN TRAN;

DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT SiteID, NewSource, NewToBeProcessed FROM @new ORDER BY SiteID;
OPEN c;
FETCH NEXT FROM c INTO @id, @src, @tbp;
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC sys.sp_set_session_context N'SiteID', @id;

    UPDATE dbo.xml_ControlT
    SET xmlSource        = @src,
        xmlToBeProcessed = @tbp
    WHERE SiteID = @id
      AND xmlSource        LIKE 'F:\XML[_]MRAPPLE[_]%'
      AND xmlToBeProcessed LIKE 'F:\XML[_]MRAPPLE[_]%';

    SET @rows = @@ROWCOUNT;
    SET @done += @rows;
    PRINT CONCAT('Site ', @id, ': ', @rows, ' row(s) updated');

    FETCH NEXT FROM c INTO @id, @src, @tbp;
END
CLOSE c; DEALLOCATE c;

IF @done = 9
BEGIN
    COMMIT;
    PRINT 'DONE: all 9 sites now point to \\mra-sql-prd-01 and the change is committed.';
END
ELSE
BEGIN
    ROLLBACK;
    PRINT CONCAT('NOTHING CHANGED: expected 9 rows but only ', @done, ' matched, so everything was undone.');
END

SET @id = 2;
WHILE @id <= 11
BEGIN
    EXEC sys.sp_set_session_context N'SiteID', @id;
    SELECT SiteID, xmlSource, xmlToBeProcessed, ModifiedByUserName, ModifiedDateTime
    FROM dbo.xml_ControlT WHERE SiteID <> 10;
    SET @id += 1;
END
