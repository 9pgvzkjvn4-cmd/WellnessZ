-- S11: partner sourcing. Sealed bids are enforced in SQL: a tenant session cannot read a bid until its round
-- has closed; a partner session only ever reads its own bids.
CREATE SCHEMA sourcing;
GO
CREATE TABLE sourcing.Partner (
    PartnerId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Partner PRIMARY KEY,
    Code          varchar(30)    NOT NULL CONSTRAINT UQ_Partner_Code UNIQUE,
    Name          nvarchar(120)  NOT NULL,
    Type          varchar(12)    NOT NULL CONSTRAINT CK_Partner_Type CHECK (Type IN ('Distributor','BrandOwner','Wholesaler','Courier')),
    Country       char(2)        NOT NULL,
    QualityScore  decimal(4,2)   NOT NULL CONSTRAINT CK_Partner_Quality CHECK (QualityScore BETWEEN 0 AND 5),
    Approved      bit            NOT NULL
);
GO
CREATE TABLE sourcing.Request (
    RequestId    int IDENTITY(1,1) NOT NULL CONSTRAINT PK_SourcingRequest PRIMARY KEY,
    TenantId     int            NOT NULL CONSTRAINT FK_SourcingRequest_Tenant REFERENCES platform.Tenant(TenantId),
    CampaignId   int            NULL CONSTRAINT FK_SourcingRequest_Campaign REFERENCES pulse.Campaign(CampaignId),
    District     nvarchar(80)   NULL,
    Title        nvarchar(160)  NOT NULL,
    Gtin         char(14)       NULL,
    Quantity     int            NOT NULL CONSTRAINT CK_SourcingRequest_Qty CHECK (Quantity > 0),
    TargetPrice  decimal(19,4)  NOT NULL,
    Status       varchar(10)    NOT NULL CONSTRAINT CK_SourcingRequest_Status CHECK (Status IN ('Open','Closed','Awarded','Received')),
    CreatedAt    datetime2(3)   NOT NULL,
    CreatedBy    nvarchar(120)  NOT NULL
);
GO
CREATE UNIQUE INDEX UX_SourcingRequest_Combination ON sourcing.Request(TenantId, CampaignId, District) WHERE CampaignId IS NOT NULL;
GO
CREATE TABLE sourcing.Round (
    RoundId    int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Round PRIMARY KEY,
    TenantId   int            NOT NULL,
    RequestId  int            NOT NULL CONSTRAINT FK_Round_Request REFERENCES sourcing.Request(RequestId),
    OpensAt    datetime2(3)   NOT NULL,
    ClosesAt   datetime2(3)   NOT NULL,
    ClosedAt   datetime2(3)   NULL,
    BidCount   int            NOT NULL CONSTRAINT DF_Round_BidCount DEFAULT (0),
    CONSTRAINT CK_Round_Window CHECK (ClosesAt > OpensAt)
);
GO
CREATE TABLE sourcing.Bid (
    BidId         int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Bid PRIMARY KEY,
    TenantId      int            NOT NULL,
    RoundId       int            NOT NULL CONSTRAINT FK_Bid_Round REFERENCES sourcing.Round(RoundId),
    PartnerId     int            NOT NULL CONSTRAINT FK_Bid_Partner REFERENCES sourcing.Partner(PartnerId),
    UnitCost      decimal(19,4)  NOT NULL CONSTRAINT CK_Bid_Cost CHECK (UnitCost > 0),
    LeadTimeDays  int            NOT NULL CONSTRAINT CK_Bid_Lead CHECK (LeadTimeDays BETWEEN 1 AND 120),
    Moq           int            NOT NULL CONSTRAINT CK_Bid_Moq CHECK (Moq > 0),
    QualityScore  decimal(4,2)   NOT NULL,
    SubmittedAt   datetime2(3)   NOT NULL,
    UpdatedAt     datetime2(3)   NOT NULL,
    CONSTRAINT UQ_Bid_PartnerRound UNIQUE (RoundId, PartnerId)
);
GO
-- The tenant may see how many sealed bids arrived, never their content.
CREATE TRIGGER sourcing.trg_Bid_Count ON sourcing.Bid
AFTER INSERT
AS
BEGIN
    SET NOCOUNT ON;
    UPDATE r SET BidCount = r.BidCount + i.n
    FROM sourcing.Round r JOIN (SELECT RoundId, COUNT(*) AS n FROM inserted GROUP BY RoundId) i ON i.RoundId = r.RoundId;
END;
GO
CREATE TABLE sourcing.Weighting (
    TenantId  int           NOT NULL CONSTRAINT PK_Weighting PRIMARY KEY CONSTRAINT FK_Weighting_Tenant REFERENCES platform.Tenant(TenantId),
    WPrice    decimal(4,3)  NOT NULL,
    WLead     decimal(4,3)  NOT NULL,
    WMoq      decimal(4,3)  NOT NULL,
    WQuality  decimal(4,3)  NOT NULL,
    CONSTRAINT CK_Weighting_Sum CHECK (WPrice + WLead + WMoq + WQuality = 1.000)
);
GO
CREATE TABLE sourcing.PurchaseOrder (
    PoId            int IDENTITY(1,1) NOT NULL CONSTRAINT PK_PurchaseOrder PRIMARY KEY,
    TenantId        int            NOT NULL,
    PoNo            varchar(20)    NOT NULL,
    RequestId       int            NOT NULL CONSTRAINT FK_PO_Request REFERENCES sourcing.Request(RequestId),
    BidId           int            NOT NULL CONSTRAINT FK_PO_Bid REFERENCES sourcing.Bid(BidId),
    PartnerId       int            NOT NULL CONSTRAINT FK_PO_Partner REFERENCES sourcing.Partner(PartnerId),
    Quantity        int            NOT NULL,
    UnitCost        decimal(19,4)  NOT NULL,
    Total           decimal(19,4)  NOT NULL,
    Savings         decimal(19,4)  NOT NULL,
    OverrideReason  nvarchar(300)  NULL,
    Status          varchar(10)    NOT NULL CONSTRAINT CK_PO_Status CHECK (Status IN ('Issued','Received')),
    IssuedAt        datetime2(3)   NOT NULL,
    ReceivedAt      datetime2(3)   NULL,
    CONSTRAINT UQ_PO_Request UNIQUE (RequestId),
    CONSTRAINT CK_PO_Total CHECK (Total = Quantity * UnitCost)
);
GO
EXEC security.usp_AddTenantTable 'sourcing', 'Request';
EXEC security.usp_AddTenantTable 'sourcing', 'Round';
EXEC security.usp_AddTenantTable 'sourcing', 'Weighting';
EXEC security.usp_AddTenantTable 'sourcing', 'PurchaseOrder';
GO
-- Sealed-bid predicate. Tenant sessions see bids only after the round closed; partner sessions
-- (SESSION_CONTEXT PartnerId set) see and write only their own bids, and only while the round is open.
CREATE FUNCTION security.fn_BidAccess(@TenantId int, @PartnerId int, @RoundId int)
RETURNS TABLE
WITH SCHEMABINDING
AS
RETURN
    SELECT 1 AS AccessResult
    WHERE CAST(SESSION_CONTEXT(N'IsPlatform') AS bit) = 1
       OR (@TenantId = CAST(SESSION_CONTEXT(N'TenantId') AS int)
           AND (
                (SESSION_CONTEXT(N'PartnerId') IS NOT NULL AND @PartnerId = CAST(SESSION_CONTEXT(N'PartnerId') AS int))
             OR (SESSION_CONTEXT(N'PartnerId') IS NULL AND EXISTS (
                    SELECT 1 FROM sourcing.Round r
                    WHERE r.RoundId = @RoundId AND (r.ClosedAt IS NOT NULL OR r.ClosesAt <= SYSUTCDATETIME())))
           ));
GO
CREATE FUNCTION security.fn_BidWrite(@TenantId int, @PartnerId int, @RoundId int)
RETURNS TABLE
WITH SCHEMABINDING
AS
RETURN
    SELECT 1 AS AccessResult
    WHERE CAST(SESSION_CONTEXT(N'IsPlatform') AS bit) = 1
       OR (@TenantId = CAST(SESSION_CONTEXT(N'TenantId') AS int)
           AND @PartnerId = CAST(SESSION_CONTEXT(N'PartnerId') AS int)
           AND EXISTS (SELECT 1 FROM sourcing.Round r
                       WHERE r.RoundId = @RoundId AND r.ClosedAt IS NULL AND r.ClosesAt > SYSUTCDATETIME()));
GO
CREATE SECURITY POLICY security.SealedBidPolicy
    ADD FILTER PREDICATE security.fn_BidAccess(TenantId, PartnerId, RoundId) ON sourcing.Bid,
    ADD BLOCK  PREDICATE security.fn_BidWrite(TenantId, PartnerId, RoundId) ON sourcing.Bid AFTER INSERT,
    ADD BLOCK  PREDICATE security.fn_BidWrite(TenantId, PartnerId, RoundId) ON sourcing.Bid AFTER UPDATE
WITH (STATE = ON);
GO
