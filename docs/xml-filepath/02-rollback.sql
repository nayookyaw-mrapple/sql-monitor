-- ROLLBACK for the xml_ControlT path fix (run only AFTER the fix was committed).
-- Puts xmlSource and xmlToBeProcessed back to the values read on 14 Dec 2026, before the fix.
-- Commits by itself only when all nine rows were put back; otherwise it undoes everything.
SET NOCOUNT ON;
SET XACT_ABORT ON;

DECLARE @old TABLE (SiteID int PRIMARY KEY, OldSource varchar(200), OldToBeProcessed varchar(200));
INSERT @old VALUES
 (2,  'F:\XML_MRAPPLE_Whakatu\XML_SOURCE',                  'F:\XML_MRAPPLE_Whakatu\XML_ToBeProcessed'),
 (3,  'F:\XML_MRAPPLE_Hastings\XML_SOURCE',                 'F:\XML_MRAPPLE_Hastings\XML_ToBeProcessed'),
 (4,  'F:\XML_MRAPPLE_Longview\XML_SOURCE',                 'F:\XML_MRAPPLE_Longview\XML_ToBeProcessed'),
 (5,  'F:\XML_MRAPPLE_Henderson\XML_SOURCE',                'F:\XML_MRAPPLE_Henderson\XML_ToBeProcessed'),
 (6,  'F:\XML_MRAPPLE_Hill\XML_SOURCE',                     'F:\XML_MRAPPLE_Hill\XML_ToBeProcessed'),
 (7,  'F:\XML_MRAPPLE_Kirkwood\XML_SOURCE',                 'F:\XML_MRAPPLE_Kirkwood\XML_ToBeProcessed'),
 (8,  'F:\XML_MRAPPLE_Waipawa\XML_SOURCE',                  'F:\XML_MRAPPLE_Waipawa\XML_ToBeProcessed'),
 (9,  'F:\XML_MRAPPLE_HavelockNorth\XML_SOURCE',            'F:\XML_MRAPPLE_HavelockNorth\XML_ToBeProcessed'),
 (11, 'F:\XML_MRAPPLE_Whakatu_Pallet_Coldstore\XML_SOURCE', 'F:\XML_MRAPPLE_Whakatu_Pallet_Coldstore\XML_ToBeProcessed');

DECLARE @id int, @src varchar(200), @tbp varchar(200), @rows int, @done int = 0;

BEGIN TRAN;

DECLARE c CURSOR LOCAL FAST_FORWARD FOR SELECT SiteID, OldSource, OldToBeProcessed FROM @old ORDER BY SiteID;
OPEN c;
FETCH NEXT FROM c INTO @id, @src, @tbp;
WHILE @@FETCH_STATUS = 0
BEGIN
    EXEC sys.sp_set_session_context N'SiteID', @id;

    UPDATE dbo.xml_ControlT
    SET xmlSource        = @src,
        xmlToBeProcessed = @tbp
    WHERE SiteID = @id
      AND xmlSource        LIKE '\\mra-sql-prd-01\%'
      AND xmlToBeProcessed LIKE '\\mra-sql-prd-01\%';

    SET @rows = @@ROWCOUNT;
    SET @done += @rows;
    PRINT CONCAT('Site ', @id, ': ', @rows, ' row(s) put back');

    FETCH NEXT FROM c INTO @id, @src, @tbp;
END
CLOSE c; DEALLOCATE c;

IF @done = 9
BEGIN
    COMMIT;
    PRINT 'DONE: all 9 sites put back to the old F:\ paths and committed.';
END
ELSE
BEGIN
    ROLLBACK;
    PRINT CONCAT('NOTHING CHANGED: expected 9 rows but only ', @done, ' matched, so everything was undone.');
END

-- Show the result
SET @id = 2;
WHILE @id <= 11
BEGIN
    EXEC sys.sp_set_session_context N'SiteID', @id;
    SELECT SiteID, xmlSource, xmlToBeProcessed, ModifiedByUserName, ModifiedDateTime
    FROM dbo.xml_ControlT WHERE SiteID <> 10;
    SET @id += 1;
END
