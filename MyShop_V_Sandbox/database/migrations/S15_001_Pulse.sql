-- S10: Demand Pulse (campaigns, one vote per verified account) and Demand Intelligence.
CREATE SCHEMA pulse;
GO
CREATE TABLE pulse.Campaign (
    CampaignId    int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Campaign PRIMARY KEY,
    TenantId      int            NOT NULL CONSTRAINT FK_Campaign_Tenant REFERENCES platform.Tenant(TenantId),
    Title         nvarchar(160)  NOT NULL,
    Gtin          char(14)       NULL CONSTRAINT FK_Campaign_Product REFERENCES catalog.Product(Gtin),
    ConceptName   nvarchar(160)  NULL,
    Brand         nvarchar(120)  NOT NULL,
    SegmentName   nvarchar(80)   NOT NULL,
    Districts     nvarchar(400)  NOT NULL,
    StartsAt      datetime2(0)   NOT NULL,
    EndsAt        datetime2(0)   NOT NULL,
    TargetPrice   decimal(19,4)  NOT NULL CONSTRAINT CK_Campaign_Price CHECK (TargetPrice > 0),
    FundedBy      varchar(10)    NOT NULL CONSTRAINT CK_Campaign_Funded CHECK (FundedBy IN ('Tenant','Brand')),
    PartnerId     int            NULL,
    Status        varchar(10)    NOT NULL CONSTRAINT CK_Campaign_Status CHECK (Status IN ('Draft','Live','Closed')),
    CreatedAt     datetime2(3)   NOT NULL,
    CONSTRAINT CK_Campaign_Target CHECK (Gtin IS NOT NULL OR ConceptName IS NOT NULL),
    CONSTRAINT CK_Campaign_Window CHECK (EndsAt > StartsAt)
);
GO
CREATE TABLE pulse.Vote (
    VoteId             bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Vote PRIMARY KEY,
    TenantId           int            NOT NULL,
    CampaignId         int            NOT NULL CONSTRAINT FK_Vote_Campaign REFERENCES pulse.Campaign(CampaignId),
    UserId             int            NOT NULL CONSTRAINT FK_Vote_User REFERENCES idn.[User](UserId),
    Answer             varchar(14)    NOT NULL CONSTRAINT CK_Vote_Answer CHECK (Answer IN ('WouldBuy','WouldBuyLower','NotForMe')),
    StatedPrice        decimal(19,4)  NULL,
    Frequency          varchar(12)    NULL CONSTRAINT CK_Vote_Frequency CHECK (Frequency IN ('Weekly','Monthly','Quarterly','Occasionally')),
    District           nvarchar(80)   NOT NULL,
    DeviceFingerprint  varchar(64)    NOT NULL,
    VotedAt            datetime2(3)   NOT NULL,
    CONSTRAINT UQ_Vote_OnePerAccount UNIQUE (CampaignId, UserId),
    CONSTRAINT CK_Vote_Price CHECK ((Answer = 'WouldBuyLower' AND StatedPrice > 0) OR (Answer <> 'WouldBuyLower'))
);
GO
CREATE INDEX IX_Vote_Campaign ON pulse.Vote(TenantId, CampaignId, District) INCLUDE (Answer);
CREATE INDEX IX_Vote_Device ON pulse.Vote(TenantId, DeviceFingerprint, VotedAt);
GO
CREATE TABLE pulse.Threshold (
    TenantId          int  NOT NULL CONSTRAINT PK_Threshold PRIMARY KEY CONSTRAINT FK_Threshold_Tenant REFERENCES platform.Tenant(TenantId),
    CommittedBuyers   int  NOT NULL CONSTRAINT DF_Threshold DEFAULT (500) CONSTRAINT CK_Threshold CHECK (CommittedBuyers > 0)
);
GO
-- Excluded votes are kept, never silently deleted.
CREATE TABLE pulse.VoteExclusion (
    VoteId      bigint         NOT NULL CONSTRAINT PK_VoteExclusion PRIMARY KEY CONSTRAINT FK_VoteExclusion_Vote REFERENCES pulse.Vote(VoteId),
    TenantId    int            NOT NULL,
    RuleCode    varchar(30)    NOT NULL,
    Reason      nvarchar(200)  NOT NULL,
    ExcludedAt  datetime2(3)   NOT NULL,
    ReviewedBy  nvarchar(120)  NULL,
    Reinstated  bit            NOT NULL CONSTRAINT DF_VoteExclusion_Reinstated DEFAULT (0)
);
GO
-- Demand Intelligence: committed buyers per campaign x district (excluded votes removed).
CREATE VIEW pulse.vDemandCombination
AS
SELECT v.TenantId, c.CampaignId, c.Title, c.Brand, c.SegmentName, v.District,
       SUM(CASE WHEN v.Answer IN ('WouldBuy','WouldBuyLower') THEN 1 ELSE 0 END) AS CommittedBuyers,
       SUM(CASE WHEN v.Answer = 'WouldBuy' THEN 1 ELSE 0 END) AS WouldBuy,
       SUM(CASE WHEN v.Answer = 'WouldBuyLower' THEN 1 ELSE 0 END) AS WouldBuyLower,
       SUM(CASE WHEN v.Answer = 'NotForMe' THEN 1 ELSE 0 END) AS NotForMe,
       AVG(CASE WHEN v.Answer = 'WouldBuyLower' THEN v.StatedPrice END) AS AvgStatedPrice,
       SUM(CASE WHEN v.Frequency IN ('Weekly','Monthly') THEN 1 ELSE 0 END) AS FrequentBuyers,
       c.TargetPrice
FROM pulse.Vote v
JOIN pulse.Campaign c ON c.CampaignId = v.CampaignId
WHERE NOT EXISTS (SELECT 1 FROM pulse.VoteExclusion x WHERE x.VoteId = v.VoteId AND x.Reinstated = 0)
GROUP BY v.TenantId, c.CampaignId, c.Title, c.Brand, c.SegmentName, v.District, c.TargetPrice;
GO
EXEC security.usp_AddTenantTable 'pulse', 'Campaign';
EXEC security.usp_AddTenantTable 'pulse', 'Vote';
EXEC security.usp_AddTenantTable 'pulse', 'Threshold';
EXEC security.usp_AddTenantTable 'pulse', 'VoteExclusion';
GO
