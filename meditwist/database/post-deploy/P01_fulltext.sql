-- P01 Optional full-text index. Skips itself when full-text search is not installed (for
-- example the Linux SQL Server container image). Search always works through the escaped LIKE
-- fallback in kb.usp_SearchEvidence.
IF FULLTEXTSERVICEPROPERTY('IsFullTextInstalled') = 1
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.fulltext_catalogs WHERE name = 'MediTwistCatalog')
        EXEC (N'CREATE FULLTEXT CATALOG MediTwistCatalog');
    IF NOT EXISTS (SELECT 1 FROM sys.fulltext_indexes WHERE object_id = OBJECT_ID('kb.EvidenceCard'))
        EXEC (N'CREATE FULLTEXT INDEX ON kb.EvidenceCard (Title, Statement, Keywords) KEY INDEX PK_EvidenceCard ON MediTwistCatalog WITH CHANGE_TRACKING AUTO');
    PRINT 'Full-text index ready';
END
ELSE
    PRINT 'Full-text search not installed: skipped (LIKE fallback in use)';
GO
