-- I5_050 Governance: rules, change requests and approvals. Nobody approves their own change:
-- the Domain refuses it and the trigger below refuses it again in the database.
CREATE TABLE gov.GovernanceRule (
    TenantId          uniqueidentifier NOT NULL CONSTRAINT PK_GovernanceRule PRIMARY KEY CONSTRAINT FK_GovernanceRule_Tenant REFERENCES core.Tenant(TenantId),
    RequiredApprovals tinyint          NOT NULL CONSTRAINT CK_GovernanceRule_Approvals CHECK (RequiredApprovals BETWEEN 1 AND 5),
    ReviewCycleMonths tinyint          NOT NULL CONSTRAINT CK_GovernanceRule_Cycle CHECK (ReviewCycleMonths BETWEEN 1 AND 60),
    ModifiedUtc       datetime2(3)     NOT NULL CONSTRAINT DF_GovernanceRule_Modified DEFAULT SYSUTCDATETIME(),
    ModifiedBy        nvarchar(128)    NOT NULL
);
CREATE TABLE gov.ChangeRequest (
    ChangeRequestId   uniqueidentifier NOT NULL CONSTRAINT PK_ChangeRequest PRIMARY KEY,
    TenantId          uniqueidentifier NOT NULL CONSTRAINT FK_ChangeRequest_Tenant REFERENCES core.Tenant(TenantId),
    PathwayId         uniqueidentifier NOT NULL,
    Kind              varchar(16)      NOT NULL CONSTRAINT CK_ChangeRequest_Kind CHECK (Kind IN ('Edit','Restore','Merge')),
    Title             nvarchar(300)    NOT NULL,
    BaseVersionNo     int              NOT NULL,
    ProposedJson      nvarchar(max)    NOT NULL CONSTRAINT CK_ChangeRequest_Json CHECK (ISJSON(ProposedJson) = 1),
    Classification    varchar(16)      NOT NULL CONSTRAINT CK_ChangeRequest_Class CHECK (Classification IN ('Stricter','Neutral','Looser')),
    Rationale         nvarchar(1000)   NULL,
    RequiredApprovals tinyint          NOT NULL,
    Status            varchar(16)      NOT NULL CONSTRAINT CK_ChangeRequest_Status CHECK (Status IN ('Draft','Submitted','Approved','Rejected','Published')),
    AuthorUserId      nvarchar(128)    NOT NULL,
    ConflictsJson     nvarchar(max)    NULL,
    TargetUniversalVersion int         NULL,
    CreatedUtc        datetime2(3)     NOT NULL CONSTRAINT DF_ChangeRequest_Created DEFAULT SYSUTCDATETIME(),
    SubmittedUtc      datetime2(3)     NULL,
    DecidedUtc        datetime2(3)     NULL,
    PublishedUtc      datetime2(3)     NULL,
    EffectiveFrom     date             NULL,
    PublishedPathwayId uniqueidentifier NULL,
    PublishedVersionNo int             NULL,
    -- A looser change always carries a rationale of at least 20 characters.
    CONSTRAINT CK_ChangeRequest_Rationale CHECK (Classification <> 'Looser' OR LEN(LTRIM(RTRIM(ISNULL(Rationale, N'')))) >= 20)
);
CREATE INDEX IX_ChangeRequest_Status ON gov.ChangeRequest (TenantId, Status, CreatedUtc DESC);

CREATE TABLE gov.Approval (
    ApprovalId      uniqueidentifier NOT NULL CONSTRAINT PK_Approval PRIMARY KEY,
    TenantId        uniqueidentifier NOT NULL,
    ChangeRequestId uniqueidentifier NOT NULL CONSTRAINT FK_Approval_ChangeRequest REFERENCES gov.ChangeRequest(ChangeRequestId),
    ApproverUserId  nvarchar(128)    NOT NULL,
    Decision        varchar(8)       NOT NULL CONSTRAINT CK_Approval_Decision CHECK (Decision IN ('Approve','Reject')),
    Comment         nvarchar(500)    NULL,
    DecidedUtc      datetime2(3)     NOT NULL CONSTRAINT DF_Approval_Decided DEFAULT SYSUTCDATETIME(),
    Signature       char(64)         NOT NULL,
    CONSTRAINT UQ_Approval_Once UNIQUE (ChangeRequestId, ApproverUserId)
);
GO
CREATE TRIGGER gov.trg_Approval_NoSelfApproval ON gov.Approval
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (SELECT 1 FROM inserted i
               JOIN gov.ChangeRequest c ON c.ChangeRequestId = i.ChangeRequestId
               WHERE c.AuthorUserId = i.ApproverUserId)
        THROW 51001, N'Self-approval is not allowed: the author of a change cannot approve it.', 1;
    IF EXISTS (SELECT 1 FROM inserted i
               JOIN gov.ChangeRequest c ON c.ChangeRequestId = i.ChangeRequestId
               WHERE c.TenantId <> i.TenantId OR c.Status <> 'Submitted')
        THROW 51002, N'Approvals are only recorded for submitted changes of the same tenant.', 1;
END
GO
ALTER SECURITY POLICY sec.TenantIsolationPolicy
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON gov.GovernanceRule,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON gov.GovernanceRule AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON gov.GovernanceRule AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON gov.ChangeRequest,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON gov.ChangeRequest AFTER INSERT,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON gov.ChangeRequest AFTER UPDATE,
    ADD FILTER PREDICATE sec.fn_TenantAccess(TenantId) ON gov.Approval,
    ADD BLOCK  PREDICATE sec.fn_TenantAccess(TenantId) ON gov.Approval AFTER INSERT;
GO
-- A decision, once recorded, cannot be changed by the application.
DENY UPDATE ON gov.Approval TO mt_app_role;
GO
