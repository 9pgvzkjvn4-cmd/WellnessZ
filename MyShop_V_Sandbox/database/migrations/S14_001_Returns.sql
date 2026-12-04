-- S9: returns and replacements.
CREATE SCHEMA returns;
GO
CREATE TABLE returns.Policy (
    PolicyId                     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_ReturnPolicy PRIMARY KEY,
    TenantId                     int            NOT NULL CONSTRAINT FK_ReturnPolicy_Tenant REFERENCES platform.Tenant(TenantId),
    Name                         nvarchar(80)   NOT NULL,
    UnopenedWindowDays           int            NOT NULL CONSTRAINT CK_ReturnPolicy_Window CHECK (UnopenedWindowDays BETWEEN 0 AND 365),
    OpenedHygieneReturnable      bit            NOT NULL,
    FaultyReplacementFirst       bit            NOT NULL,
    TransitDamageInstantReplace  bit            NOT NULL,
    PointsBonusPct               decimal(5,2)   NOT NULL CONSTRAINT CK_ReturnPolicy_Bonus CHECK (PointsBonusPct BETWEEN 0 AND 100),
    CONSTRAINT UQ_ReturnPolicy_Tenant UNIQUE (TenantId)
);
GO
CREATE TABLE returns.[Case] (
    CaseId         bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_ReturnCase PRIMARY KEY,
    TenantId       int            NOT NULL,
    OrderId        bigint         NOT NULL CONSTRAINT FK_ReturnCase_Order REFERENCES sales.[Order](OrderId),
    UserId         int            NOT NULL,
    Reason         varchar(16)    NOT NULL CONSTRAINT CK_ReturnCase_Reason CHECK (Reason IN ('Unopened','OpenedHygiene','Faulty','TransitDamage','ChangedMind')),
    Outcome        varchar(12)    NOT NULL CONSTRAINT CK_ReturnCase_Outcome CHECK (Outcome IN ('Refund','Points','Replacement','Refused')),
    Method         varchar(14)    NULL CONSTRAINT CK_ReturnCase_Method CHECK (Method IN ('CourierPickup','StoreDropOff','None')),
    Status         varchar(12)    NOT NULL CONSTRAINT CK_ReturnCase_Status CHECK (Status IN ('Open','Approved','Refused','Completed')),
    RefundAmount   decimal(19,4)  NOT NULL CONSTRAINT DF_ReturnCase_Refund DEFAULT (0),
    BonusPoints    int            NOT NULL CONSTRAINT DF_ReturnCase_Bonus DEFAULT (0),
    DecisionNote   nvarchar(300)  NULL,
    CreatedAt      datetime2(3)   NOT NULL
);
GO
CREATE TABLE returns.CaseLine (
    CaseLineId   bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_ReturnCaseLine PRIMARY KEY,
    TenantId     int     NOT NULL,
    CaseId       bigint  NOT NULL CONSTRAINT FK_ReturnCaseLine_Case REFERENCES returns.[Case](CaseId),
    OrderLineId  bigint  NOT NULL CONSTRAINT FK_ReturnCaseLine_OrderLine REFERENCES sales.OrderLine(OrderLineId),
    Qty          int     NOT NULL CONSTRAINT CK_ReturnCaseLine_Qty CHECK (Qty > 0)
);
GO
-- Quantity returned never exceeds quantity bought (across all non-refused cases).
CREATE TRIGGER returns.trg_CaseLine_Qty ON returns.CaseLine
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1
        FROM (SELECT DISTINCT OrderLineId FROM inserted) i
        JOIN sales.OrderLine ol ON ol.OrderLineId = i.OrderLineId
        CROSS APPLY (SELECT SUM(cl.Qty) AS Returned
                     FROM returns.CaseLine cl JOIN returns.[Case] c ON c.CaseId = cl.CaseId
                     WHERE cl.OrderLineId = i.OrderLineId AND c.Outcome <> 'Refused') r
        WHERE r.Returned > ol.Qty)
        THROW 51020, 'Quantity returned exceeds quantity bought.', 1;
END;
GO
CREATE TABLE returns.Evidence (
    EvidenceId   bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_ReturnEvidence PRIMARY KEY,
    TenantId     int            NOT NULL,
    CaseId       bigint         NOT NULL CONSTRAINT FK_ReturnEvidence_Case REFERENCES returns.[Case](CaseId),
    FilePath     nvarchar(300)  NOT NULL,
    ContentType  varchar(40)    NOT NULL CONSTRAINT CK_ReturnEvidence_Type CHECK (ContentType IN ('image/jpeg','image/png','image/webp')),
    SizeBytes    int            NOT NULL CONSTRAINT CK_ReturnEvidence_Size CHECK (SizeBytes BETWEEN 1 AND 5242880),
    Sha256       char(64)       NOT NULL,
    UploadedAt   datetime2(3)   NOT NULL
);
GO
EXEC security.usp_AddTenantTable 'returns', 'Policy';
EXEC security.usp_AddTenantTable 'returns', 'Case';
EXEC security.usp_AddTenantTable 'returns', 'CaseLine';
EXEC security.usp_AddTenantTable 'returns', 'Evidence';
GO
