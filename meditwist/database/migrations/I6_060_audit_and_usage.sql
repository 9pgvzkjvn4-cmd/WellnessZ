-- I6_060 Audit ledger (append-only) and usage events (columnstore). Users are stored as a keyed
-- hash, never as an id, in usage events.
CREATE TABLE audit.AuditEvent (
    AuditEventId bigint IDENTITY(1,1) NOT NULL,
    TenantId     uniqueidentifier NOT NULL,
    OccurredUtc  datetime2(3)     NOT NULL CONSTRAINT DF_AuditEvent_Occurred DEFAULT SYSUTCDATETIME(),
    ActorUserId  nvarchar(128)    NOT NULL,
    ActorRole    varchar(64)      NULL,
    Action       varchar(64)      NOT NULL,
    EntityType   varchar(64)      NOT NULL,
    EntityId     nvarchar(128)    NULL,
    Outcome      varchar(16)      NOT NULL,
    DetailsJson  nvarchar(2000)   NULL,
    TraceId      varchar(64)      NULL
)
WITH (LEDGER = ON (APPEND_ONLY = ON));
CREATE CLUSTERED INDEX CX_AuditEvent ON audit.AuditEvent (TenantId, AuditEventId);

CREATE TABLE audit.UsageEvent (
    TenantId     uniqueidentifier NOT NULL,
    OccurredUtc  datetime2(3)     NOT NULL,
    EventType    varchar(32)      NOT NULL,
    UserHash     binary(32)       NOT NULL,
    RoleCode     varchar(32)      NULL,
    DepartmentId uniqueidentifier NULL,
    PathwayId    uniqueidentifier NULL,
    CardId       uniqueidentifier NULL,
    Query        nvarchar(200)    NULL,
    ResultCount  int              NULL,
    LanguageCode varchar(8)       NULL,
    IsSample     bit              NOT NULL CONSTRAINT DF_UsageEvent_Sample DEFAULT 0
);
CREATE CLUSTERED COLUMNSTORE INDEX CCI_UsageEvent ON audit.UsageEvent;
GO
ALTER SECURITY POLICY sec.TenantIsolationPolicy
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON audit.AuditEvent,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON audit.AuditEvent AFTER INSERT,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON audit.UsageEvent,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON audit.UsageEvent AFTER INSERT;
GO
CREATE VIEW audit.vw_SearchesWithoutAnswer
AS
SELECT TenantId, LOWER(LTRIM(RTRIM(Query))) AS Query, COUNT_BIG(*) AS Searches, MAX(OccurredUtc) AS LastSearchedUtc,
       CAST(MAX(CAST(IsSample AS int)) AS bit) AS IncludesSample
FROM audit.UsageEvent
WHERE EventType = 'Search' AND ResultCount = 0 AND Query IS NOT NULL
GROUP BY TenantId, LOWER(LTRIM(RTRIM(Query)));
GO
CREATE VIEW audit.vw_PathwayAdoption
AS
SELECT TenantId, PathwayId, DepartmentId, COUNT_BIG(*) AS Views, MAX(OccurredUtc) AS LastViewedUtc
FROM audit.UsageEvent
WHERE EventType = 'ViewPathway' AND PathwayId IS NOT NULL
GROUP BY TenantId, PathwayId, DepartmentId;
GO
