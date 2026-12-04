-- R1 baseline: hash-chained, append-only audit log.
CREATE SCHEMA audit;
GO
CREATE TABLE audit.AuditLog (
    AuditId   bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_AuditLog PRIMARY KEY,
    TenantId  int            NULL,
    At        datetime2(3)   NOT NULL,
    Actor     nvarchar(120)  NOT NULL,
    Action    varchar(80)    NOT NULL,
    Entity    varchar(80)    NOT NULL,
    EntityId  nvarchar(80)   NULL,
    Data      nvarchar(max)  NULL,
    PrevHash  varbinary(32)  NULL,
    Hash      varbinary(32)  NOT NULL
);
GO
CREATE INDEX IX_AuditLog_Tenant ON audit.AuditLog(TenantId, AuditId DESC);
GO
CREATE TRIGGER audit.trg_AuditLog_AppendOnly ON audit.AuditLog
INSTEAD OF UPDATE, DELETE
AS
BEGIN
    THROW 51000, 'audit.AuditLog is append-only.', 1;
END;
GO
CREATE PROCEDURE audit.usp_Append
    @TenantId int, @Actor nvarchar(120), @Action varchar(80), @Entity varchar(80),
    @EntityId nvarchar(80) = NULL, @Data nvarchar(max) = NULL
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    BEGIN TRAN;
        DECLARE @prev varbinary(32) =
            (SELECT TOP (1) Hash FROM audit.AuditLog WITH (UPDLOCK, HOLDLOCK) ORDER BY AuditId DESC);
        DECLARE @at datetime2(3) = SYSUTCDATETIME();
        DECLARE @h varbinary(32) = HASHBYTES('SHA2_256', CONCAT(
            CONVERT(varchar(64), @prev, 2), '|', @TenantId, '|', CONVERT(varchar(30), @at, 126), '|',
            @Actor, '|', @Action, '|', @Entity, '|', @EntityId, '|', @Data));
        INSERT audit.AuditLog(TenantId, At, Actor, Action, Entity, EntityId, Data, PrevHash, Hash)
        VALUES (@TenantId, @at, @Actor, @Action, @Entity, @EntityId, @Data, @prev, @h);
    COMMIT;
END;
GO
-- Verifies the chain; returns the first broken AuditId or NULL.
CREATE PROCEDURE audit.usp_VerifyChain
AS
BEGIN
    SET NOCOUNT ON;
    SELECT TOP (1) a.AuditId AS BrokenAt
    FROM audit.AuditLog a
    OUTER APPLY (SELECT TOP (1) p.Hash FROM audit.AuditLog p WHERE p.AuditId < a.AuditId ORDER BY p.AuditId DESC) prev
    WHERE ISNULL(a.PrevHash, 0x) <> ISNULL(prev.Hash, 0x)
       OR a.Hash <> HASHBYTES('SHA2_256', CONCAT(CONVERT(varchar(64), a.PrevHash, 2), '|', a.TenantId, '|',
              CONVERT(varchar(30), a.At, 126), '|', a.Actor, '|', a.Action, '|', a.Entity, '|', a.EntityId, '|', a.Data))
    ORDER BY a.AuditId;
END;
GO
