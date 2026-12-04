-- R1 baseline: versioned configuration (draft, validate, preview, publish, rollback).
CREATE SCHEMA config;
GO
CREATE TABLE config.ConfigTemplate (
    TemplateCode varchar(40)   NOT NULL CONSTRAINT PK_ConfigTemplate PRIMARY KEY,
    Name         nvarchar(120) NOT NULL,
    Market       char(2)       NOT NULL,
    Currency     char(3)       NOT NULL,
    Languages    varchar(60)   NOT NULL,
    Json         nvarchar(max) NOT NULL CONSTRAINT CK_ConfigTemplate_Json CHECK (ISJSON(Json) = 1)
);
GO
CREATE TABLE config.TenantConfigVersion (
    TenantId     int            NOT NULL CONSTRAINT FK_TCV_Tenant REFERENCES platform.Tenant(TenantId),
    Version      int            NOT NULL,
    Status       varchar(12)    NOT NULL,
    Json         nvarchar(max)  NOT NULL CONSTRAINT CK_TCV_Json CHECK (ISJSON(Json) = 1),
    Comment      nvarchar(300)  NULL,
    CreatedBy    nvarchar(120)  NOT NULL,
    CreatedAt    datetime2(3)   NOT NULL CONSTRAINT DF_TCV_CreatedAt DEFAULT (SYSUTCDATETIME()),
    PublishedBy  nvarchar(120)  NULL,
    PublishedAt  datetime2(3)   NULL,
    CONSTRAINT PK_TenantConfigVersion PRIMARY KEY (TenantId, Version),
    CONSTRAINT CK_TCV_Status CHECK (Status IN ('Draft','Published','Superseded'))
);
GO
-- At most one draft and one published version per tenant.
CREATE UNIQUE INDEX UX_TCV_OneDraft ON config.TenantConfigVersion(TenantId) WHERE Status = 'Draft';
CREATE UNIQUE INDEX UX_TCV_OnePublished ON config.TenantConfigVersion(TenantId) WHERE Status = 'Published';
GO
