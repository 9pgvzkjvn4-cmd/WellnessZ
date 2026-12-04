-- I4_040 Evidence cards, translations, pathways and versions, role view rules, search.
CREATE TABLE kb.EvidenceCard (
    CardId          uniqueidentifier NOT NULL CONSTRAINT PK_EvidenceCard PRIMARY KEY,
    TenantId        uniqueidentifier NULL,
    PackCode        varchar(32)      NOT NULL,
    PackVersionSort int              NOT NULL,
    SpecialtyCode   varchar(32)      NOT NULL,
    Title           nvarchar(300)    NOT NULL,
    Statement       nvarchar(2000)   NOT NULL,
    PlainLanguage   nvarchar(1000)   NOT NULL,
    Grade           tinyint          NOT NULL CONSTRAINT CK_EvidenceCard_Grade CHECK (Grade BETWEEN 1 AND 4),
    Strength        varchar(16)      NOT NULL CONSTRAINT CK_EvidenceCard_Strength CHECK (Strength IN ('Strong','Conditional')),
    SourceCode      varchar(16)      NOT NULL CONSTRAINT FK_EvidenceCard_Source REFERENCES kb.KnowledgeSource(SourceCode),
    SourceReference nvarchar(200)    NOT NULL,
    LanguageCode    varchar(8)       NOT NULL,
    Keywords        nvarchar(400)    NOT NULL CONSTRAINT DF_EvidenceCard_Keywords DEFAULT N'',
    ReviewDue       date             NOT NULL,
    CreatedUtc      datetime2(3)     NOT NULL CONSTRAINT DF_EvidenceCard_Created DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_EvidenceCard_Pack ON kb.EvidenceCard (PackCode, SpecialtyCode);

CREATE TABLE kb.EvidenceCardTranslation (
    CardId        uniqueidentifier NOT NULL CONSTRAINT FK_CardTranslation_Card REFERENCES kb.EvidenceCard(CardId),
    LanguageCode  varchar(8)       NOT NULL,
    TenantId      uniqueidentifier NULL,
    Title         nvarchar(300)    NOT NULL,
    Statement     nvarchar(2000)   NOT NULL,
    PlainLanguage nvarchar(1000)   NOT NULL,
    ReviewStatus  tinyint          NOT NULL CONSTRAINT CK_CardTranslation_Review CHECK (ReviewStatus IN (1,2)), -- 1 machine draft, 2 reviewed
    CONSTRAINT PK_EvidenceCardTranslation PRIMARY KEY (CardId, LanguageCode)
);

CREATE TABLE kb.Pathway (
    PathwayId     uniqueidentifier NOT NULL CONSTRAINT PK_Pathway PRIMARY KEY,
    TenantId      uniqueidentifier NULL,
    Code          varchar(32)      NOT NULL,
    Title         nvarchar(300)    NOT NULL,
    SpecialtyCode varchar(32)      NOT NULL,
    PackCode      varchar(32)      NULL,
    BasePathwayId uniqueidentifier NULL CONSTRAINT FK_Pathway_Base REFERENCES kb.Pathway(PathwayId),
    IsLocalVariation AS (CAST(CASE WHEN BasePathwayId IS NULL THEN 0 ELSE 1 END AS bit)),
    CreatedUtc    datetime2(3)     NOT NULL CONSTRAINT DF_Pathway_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy     nvarchar(128)    NOT NULL,
    -- A local variation belongs to a tenant; a universal pathway never does.
    CONSTRAINT CK_Pathway_Local CHECK ((BasePathwayId IS NULL AND TenantId IS NULL) OR (BasePathwayId IS NOT NULL AND TenantId IS NOT NULL))
);
CREATE UNIQUE INDEX UX_Pathway_LocalOnce ON kb.Pathway (TenantId, BasePathwayId) WHERE BasePathwayId IS NOT NULL;

CREATE TABLE kb.PathwayVersion (
    PathwayId       uniqueidentifier NOT NULL CONSTRAINT FK_PathwayVersion_Pathway REFERENCES kb.Pathway(PathwayId),
    VersionNo       int              NOT NULL,
    TenantId        uniqueidentifier NULL,
    DefinitionJson  nvarchar(max)    NOT NULL CONSTRAINT CK_PathwayVersion_Json CHECK (ISJSON(DefinitionJson) = 1),
    PackVersion     varchar(16)      NULL,
    PackVersionSort int              NULL,
    PublishedUtc    datetime2(3)     NOT NULL CONSTRAINT DF_PathwayVersion_Published DEFAULT SYSUTCDATETIME(),
    EffectiveFrom   date             NOT NULL,
    PublishedBy     nvarchar(128)    NOT NULL,
    ChangeRequestId uniqueidentifier NULL,
    CONSTRAINT PK_PathwayVersion PRIMARY KEY (PathwayId, VersionNo)
);

CREATE TABLE kb.RoleViewRule (
    RoleCode varchar(32) NOT NULL CONSTRAINT FK_RoleViewRule_Role REFERENCES core.Role(RoleCode),
    Section  varchar(32) NOT NULL CONSTRAINT CK_RoleViewRule_Section CHECK (Section IN ('Dose','Administration','Monitoring','Interactions','Evidence','PlainLanguage')),
    CONSTRAINT PK_RoleViewRule PRIMARY KEY (RoleCode, Section)
);
GO
ALTER SECURITY POLICY sec.TenantIsolationPolicy
    ADD FILTER PREDICATE sec.fn_SharedOrTenantRead(TenantId)  ON kb.EvidenceCard,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.EvidenceCard AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.EvidenceCard AFTER UPDATE,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.EvidenceCard BEFORE UPDATE,
    ADD FILTER PREDICATE sec.fn_SharedOrTenantRead(TenantId)  ON kb.EvidenceCardTranslation,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.EvidenceCardTranslation AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.EvidenceCardTranslation AFTER UPDATE,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.EvidenceCardTranslation BEFORE UPDATE,
    ADD FILTER PREDICATE sec.fn_SharedOrTenantRead(TenantId)  ON kb.Pathway,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.Pathway AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.Pathway AFTER UPDATE,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.Pathway BEFORE UPDATE,
    ADD FILTER PREDICATE sec.fn_SharedOrTenantRead(TenantId)  ON kb.PathwayVersion,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.PathwayVersion AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.PathwayVersion AFTER UPDATE,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON kb.PathwayVersion BEFORE UPDATE;
GO
DENY INSERT, UPDATE ON kb.RoleViewRule TO mt_app_role;
-- Published versions are immutable for the application.
DENY UPDATE ON kb.PathwayVersion TO mt_app_role;
GO
-- Evidence search. Uses an escaped LIKE so it works on every edition (the Linux image has no
-- full-text search). Only cards from packs the current tenant installed are returned; the
-- tenant filter on core.TenantPack comes from row-level security.
CREATE PROCEDURE kb.usp_SearchEvidence
    @Query         nvarchar(200),
    @LanguageCode  varchar(8) = 'en',
    @SpecialtyCode varchar(32) = NULL,
    @Top           int = 25
AS
BEGIN
    SET NOCOUNT ON;
    DECLARE @q nvarchar(200) = LTRIM(RTRIM(ISNULL(@Query, N'')));
    IF LEN(@q) < 2 BEGIN SELECT TOP 0 CAST(NULL AS uniqueidentifier) AS CardId; RETURN; END;

    DECLARE @words TABLE (Pattern nvarchar(220) NOT NULL);
    INSERT @words (Pattern)
    SELECT N'%' + REPLACE(REPLACE(REPLACE(value, N'[', N'[[]'), N'%', N'[%]'), N'_', N'[_]') + N'%'
    FROM STRING_SPLIT(@q, N' ')
    WHERE LEN(value) >= 2;

    DECLARE @wordCount int = (SELECT COUNT(*) FROM @words);

    WITH candidates AS (
        SELECT c.CardId, c.SpecialtyCode, c.PackCode, c.Grade, c.Strength, c.SourceCode, c.SourceReference, c.ReviewDue,
               COALESCE(t.Title, c.Title) AS Title,
               COALESCE(t.Statement, c.Statement) AS Statement,
               COALESCE(t.PlainLanguage, c.PlainLanguage) AS PlainLanguage,
               CASE WHEN t.CardId IS NULL THEN c.LanguageCode ELSE t.LanguageCode END AS LanguageCode,
               CAST(CASE WHEN t.ReviewStatus = 1 THEN 1 ELSE 0 END AS bit) AS IsMachineDraft,
               CONCAT(c.Title, N' ', c.Statement, N' ', c.PlainLanguage, N' ', c.Keywords, N' ',
                      t.Title, N' ', t.Statement, N' ', t.PlainLanguage) AS Haystack
        FROM kb.EvidenceCard c
        JOIN core.TenantPack tp ON tp.PackCode = c.PackCode AND c.PackVersionSort <= tp.VersionSort
        LEFT JOIN kb.EvidenceCardTranslation t ON t.CardId = c.CardId AND t.LanguageCode = @LanguageCode AND @LanguageCode <> 'en'
        WHERE (@SpecialtyCode IS NULL OR c.SpecialtyCode = @SpecialtyCode)
    )
    SELECT TOP (@Top) CardId, SpecialtyCode, PackCode, Title, Statement, PlainLanguage, Grade, Strength,
           SourceCode, SourceReference, ReviewDue, LanguageCode, IsMachineDraft
    FROM candidates cand
    WHERE (SELECT COUNT(*) FROM @words w WHERE cand.Haystack LIKE w.Pattern) = @wordCount
    ORDER BY Grade, Title;
END
GO
