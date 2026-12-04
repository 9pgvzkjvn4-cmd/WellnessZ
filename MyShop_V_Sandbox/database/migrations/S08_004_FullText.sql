-- S3: full-text index for ISearchIndex (CONTAINSTABLE). Created only when the Full-Text feature is installed;
-- otherwise the search adapter falls back to LIKE and reports it on /api/sandbox/info.
IF FULLTEXTSERVICEPROPERTY('IsFullTextInstalled') = 1
BEGIN
    EXEC('CREATE FULLTEXT CATALOG ftMyShop AS DEFAULT;');
    EXEC('CREATE FULLTEXT INDEX ON catalog.Product(Name LANGUAGE 0, Brand LANGUAGE 0, Description LANGUAGE 0) KEY INDEX PK_Product ON ftMyShop WITH (CHANGE_TRACKING = AUTO);');
END
ELSE
    PRINT 'Full-Text Search not installed: search uses the LIKE fallback.';
GO
