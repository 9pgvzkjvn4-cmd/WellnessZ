-- I2_020 Seven-layer configuration. ConfigObject is a system-versioned temporal table, so every
-- earlier value is kept automatically and can be shown as history.
CREATE TABLE cfg.ConfigLayer (
    LayerId tinyint     NOT NULL CONSTRAINT PK_ConfigLayer PRIMARY KEY,
    Code    varchar(16) NOT NULL CONSTRAINT UQ_ConfigLayer_Code UNIQUE,
    Name    nvarchar(50) NOT NULL
);
INSERT cfg.ConfigLayer (LayerId, Code, Name) VALUES
 (1,'Universal',N'Universal'),(2,'Country',N'Country'),(3,'Organisation',N'Organisation'),
 (4,'Site',N'Site'),(5,'Specialty',N'Specialty'),(6,'Department',N'Department'),(7,'User',N'User');

CREATE TABLE cfg.ConfigKey (
    KeyName     varchar(64)   NOT NULL CONSTRAINT PK_ConfigKey PRIMARY KEY,
    Description nvarchar(400) NOT NULL,
    ValueType   varchar(16)   NOT NULL CONSTRAINT CK_ConfigKey_Type CHECK (ValueType IN ('string','number','stringList','colour','phone','language')),
    MinLayer    tinyint       NOT NULL CONSTRAINT FK_ConfigKey_Min REFERENCES cfg.ConfigLayer(LayerId),
    MaxLayer    tinyint       NOT NULL CONSTRAINT FK_ConfigKey_Max REFERENCES cfg.ConfigLayer(LayerId),
    CONSTRAINT CK_ConfigKey_Range CHECK (MinLayer <= MaxLayer)
);

CREATE TABLE cfg.ConfigObject (
    ConfigObjectId uniqueidentifier NOT NULL CONSTRAINT PK_ConfigObject PRIMARY KEY NONCLUSTERED CONSTRAINT DF_ConfigObject_Id DEFAULT NEWSEQUENTIALID(),
    TenantId       uniqueidentifier NULL,
    LayerId        tinyint          NOT NULL CONSTRAINT FK_ConfigObject_Layer REFERENCES cfg.ConfigLayer(LayerId),
    ScopeKey       nvarchar(128)    NOT NULL,
    KeyName        varchar(64)      NOT NULL CONSTRAINT FK_ConfigObject_Key REFERENCES cfg.ConfigKey(KeyName),
    ValueJson      nvarchar(4000)   NOT NULL CONSTRAINT CK_ConfigObject_Json CHECK (ISJSON(ValueJson, VALUE) = 1),
    IsLocked       bit              NOT NULL CONSTRAINT DF_ConfigObject_Locked DEFAULT 0,
    ModifiedBy     nvarchar(128)    NOT NULL,
    ValidFrom      datetime2(3) GENERATED ALWAYS AS ROW START NOT NULL,
    ValidTo        datetime2(3) GENERATED ALWAYS AS ROW END   NOT NULL,
    PERIOD FOR SYSTEM_TIME (ValidFrom, ValidTo),
    -- Universal and Country rows have a NULL tenant.
    CONSTRAINT CK_ConfigObject_Shared CHECK ((LayerId IN (1,2) AND TenantId IS NULL) OR (LayerId >= 3 AND TenantId IS NOT NULL))
)
WITH (SYSTEM_VERSIONING = ON (HISTORY_TABLE = cfg.ConfigObjectHistory));
CREATE UNIQUE CLUSTERED INDEX UX_ConfigObject_Scope ON cfg.ConfigObject (KeyName, LayerId, ScopeKey, TenantId);
GO
ALTER SECURITY POLICY sec.TenantIsolationPolicy
    ADD FILTER PREDICATE sec.fn_SharedOrTenantRead(TenantId)  ON cfg.ConfigObject,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON cfg.ConfigObject AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON cfg.ConfigObject AFTER UPDATE,
    ADD BLOCK  PREDICATE sec.fn_SharedOrTenantWrite(TenantId) ON cfg.ConfigObject BEFORE UPDATE,
    ADD FILTER PREDICATE sec.fn_SharedOrTenantRead(TenantId)  ON cfg.ConfigObjectHistory;
GO
-- The reference tables are product data: the application reads them only.
DENY INSERT, UPDATE ON cfg.ConfigLayer TO mt_app_role;
DENY INSERT, UPDATE ON cfg.ConfigKey   TO mt_app_role;
GO
