-- I3_030 Knowledge sources (with licence notes) and the signed pack catalogue.
CREATE TABLE kb.KnowledgeSource (
    SourceCode  varchar(16)   NOT NULL CONSTRAINT PK_KnowledgeSource PRIMARY KEY,
    Name        nvarchar(200) NOT NULL,
    CountryCode varchar(8)    NOT NULL,
    LicenceNote nvarchar(400) NOT NULL,
    Url         nvarchar(300) NOT NULL
);
CREATE TABLE kb.KnowledgePack (
    PackId        uniqueidentifier NOT NULL CONSTRAINT PK_KnowledgePack PRIMARY KEY,
    PackCode      varchar(32)      NOT NULL,
    Version       varchar(16)      NOT NULL,
    VersionSort   int              NOT NULL,
    SpecialtyCode varchar(32)      NOT NULL CONSTRAINT FK_KnowledgePack_Specialty REFERENCES core.Specialty(SpecialtyCode),
    SourceCode    varchar(16)      NOT NULL CONSTRAINT FK_KnowledgePack_Source REFERENCES kb.KnowledgeSource(SourceCode),
    Title         nvarchar(200)    NOT NULL,
    FileName      nvarchar(200)    NOT NULL,
    Sha256        char(64)         NOT NULL,
    Signature     varchar(200)     NOT NULL,
    SizeBytes     int              NOT NULL,
    CardCount     int              NOT NULL,
    PathwayCount  int              NOT NULL,
    PublishedUtc  datetime2(3)     NOT NULL,
    IsSandbox     bit              NOT NULL CONSTRAINT DF_KnowledgePack_Sandbox DEFAULT 0,
    CONSTRAINT UQ_KnowledgePack UNIQUE (PackCode, Version)
);
GO
DENY INSERT, UPDATE ON kb.KnowledgeSource TO mt_app_role;
DENY INSERT, UPDATE ON kb.KnowledgePack   TO mt_app_role;
GO
