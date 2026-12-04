-- S12: element-level ratings ("people like me"), marketplace offers, group buy, retail media.
CREATE SCHEMA reviews;
GO
CREATE SCHEMA market;
GO
CREATE SCHEMA media;
GO
CREATE TABLE reviews.ElementTemplate (
    TemplateId  int IDENTITY(1,1) NOT NULL CONSTRAINT PK_ElementTemplate PRIMARY KEY,
    ClassCode   int            NOT NULL CONSTRAINT FK_ElementTemplate_Class REFERENCES catalog.GpcClass(ClassCode),
    Name        nvarchar(80)   NOT NULL,
    Elements    nvarchar(400)  NOT NULL CONSTRAINT CK_ElementTemplate_Json CHECK (ISJSON(Elements) = 1),
    CONSTRAINT UQ_ElementTemplate_Class UNIQUE (ClassCode)
);
GO
CREATE TABLE reviews.Review (
    ReviewId     bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Review PRIMARY KEY,
    TenantId     int            NOT NULL,
    Gtin         char(14)       NOT NULL CONSTRAINT FK_Review_Product REFERENCES catalog.Product(Gtin),
    UserId       int            NOT NULL CONSTRAINT FK_Review_User REFERENCES idn.[User](UserId),
    OrderLineId  bigint         NOT NULL CONSTRAINT FK_Review_OrderLine REFERENCES sales.OrderLine(OrderLineId),
    Overall      tinyint        NOT NULL CONSTRAINT CK_Review_Overall CHECK (Overall BETWEEN 1 AND 5),
    Body         nvarchar(1000) NULL,
    SkinType     varchar(20)    NULL,
    AgeBand      varchar(10)    NULL,
    Status       varchar(10)    NOT NULL CONSTRAINT CK_Review_Status CHECK (Status IN ('Published','Flagged','Hidden')),
    CreatedAt    datetime2(3)   NOT NULL,
    CONSTRAINT UQ_Review_OrderLine UNIQUE (OrderLineId)
);
GO
CREATE INDEX IX_Review_Gtin ON reviews.Review(TenantId, Gtin) INCLUDE (Overall, SkinType, AgeBand, Status);
GO
-- Only verified buyers after delivery: the order line must belong to the reviewer and be delivered/collected/closed.
CREATE TRIGGER reviews.trg_Review_VerifiedBuyer ON reviews.Review
AFTER INSERT, UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    IF EXISTS (
        SELECT 1 FROM inserted i
        JOIN sales.OrderLine ol ON ol.OrderLineId = i.OrderLineId
        JOIN sales.[Order] o ON o.OrderId = ol.OrderId
        WHERE ol.Gtin <> i.Gtin OR o.UserId <> i.UserId OR o.Status NOT IN ('Delivered','Collected','Closed'))
        THROW 51030, 'Reviews require a delivered order line bought by the reviewer.', 1;
END;
GO
CREATE TABLE reviews.ElementScore (
    ReviewId  bigint        NOT NULL CONSTRAINT FK_ElementScore_Review REFERENCES reviews.Review(ReviewId),
    TenantId  int           NOT NULL,
    Element   nvarchar(40)  NOT NULL,
    Score     tinyint       NOT NULL CONSTRAINT CK_ElementScore CHECK (Score BETWEEN 1 AND 5),
    CONSTRAINT PK_ElementScore PRIMARY KEY (ReviewId, Element)
);
GO
CREATE TABLE market.Seller (
    SellerId       int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Seller PRIMARY KEY,
    TenantId       int            NOT NULL CONSTRAINT FK_Seller_Tenant REFERENCES platform.Tenant(TenantId),
    Name           nvarchar(120)  NOT NULL,
    Rating         decimal(3,2)   NOT NULL CONSTRAINT CK_Seller_Rating CHECK (Rating BETWEEN 0 AND 5),
    PickupStoreId  int            NULL CONSTRAINT FK_Seller_Store REFERENCES tenant.Store(StoreId),
    TakeRate       decimal(5,4)   NOT NULL CONSTRAINT CK_Seller_TakeRate CHECK (TakeRate BETWEEN 0 AND 0.5),
    IsHouse        bit            NOT NULL
);
GO
CREATE TABLE market.Offer (
    OfferId       int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Offer PRIMARY KEY,
    TenantId      int            NOT NULL,
    SellerId      int            NOT NULL CONSTRAINT FK_Offer_Seller REFERENCES market.Seller(SellerId),
    Gtin          char(14)       NOT NULL CONSTRAINT FK_Offer_Product REFERENCES catalog.Product(Gtin),
    Price         decimal(19,4)  NOT NULL CONSTRAINT CK_Offer_Price CHECK (Price > 0),
    Currency      char(3)        NOT NULL,
    DeliveryDays  int            NOT NULL CONSTRAINT CK_Offer_Days CHECK (DeliveryDays BETWEEN 0 AND 30),
    Stock         int            NOT NULL CONSTRAINT CK_Offer_Stock CHECK (Stock >= 0),
    CONSTRAINT UQ_Offer UNIQUE (SellerId, Gtin)
);
GO
CREATE INDEX IX_Offer_Gtin ON market.Offer(TenantId, Gtin);
GO
CREATE TABLE market.GroupBuy (
    GroupBuyId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_GroupBuy PRIMARY KEY,
    TenantId       int            NOT NULL,
    Gtin           char(14)       NOT NULL CONSTRAINT FK_GroupBuy_Product REFERENCES catalog.Product(Gtin),
    TargetCount    int            NOT NULL CONSTRAINT CK_GroupBuy_Target CHECK (TargetCount > 1),
    RegularPrice   decimal(19,4)  NOT NULL,
    UnlockedPrice  decimal(19,4)  NOT NULL,
    Currency       char(3)        NOT NULL,
    Deadline       datetime2(0)   NOT NULL,
    Status         varchar(10)    NOT NULL CONSTRAINT CK_GroupBuy_Status CHECK (Status IN ('Open','Unlocked','Failed','Closed')),
    CONSTRAINT CK_GroupBuy_Price CHECK (UnlockedPrice > 0 AND UnlockedPrice < RegularPrice)
);
GO
CREATE TABLE market.GroupBuyMember (
    GroupBuyId  int            NOT NULL CONSTRAINT FK_GroupBuyMember_GroupBuy REFERENCES market.GroupBuy(GroupBuyId),
    TenantId    int            NOT NULL,
    UserId      int            NOT NULL CONSTRAINT FK_GroupBuyMember_User REFERENCES idn.[User](UserId),
    Qty         int            NOT NULL CONSTRAINT CK_GroupBuyMember_Qty CHECK (Qty BETWEEN 1 AND 10),
    PaymentId   bigint         NULL CONSTRAINT FK_GroupBuyMember_Payment REFERENCES sales.Payment(PaymentId),
    JoinedAt    datetime2(3)   NOT NULL,
    CONSTRAINT PK_GroupBuyMember PRIMARY KEY (GroupBuyId, UserId)
);
GO
CREATE TABLE media.Placement (
    PlacementId   int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Placement PRIMARY KEY,
    TenantId      int            NOT NULL,
    Type          varchar(16)    NOT NULL CONSTRAINT CK_Placement_Type CHECK (Type IN ('SponsoredListing','Pulse')),
    Gtin          char(14)       NULL,
    CampaignId    int            NULL CONSTRAINT FK_Placement_Campaign REFERENCES pulse.Campaign(CampaignId),
    Brand         nvarchar(120)  NOT NULL,
    Budget        decimal(19,4)  NOT NULL CONSTRAINT CK_Placement_Budget CHECK (Budget > 0),
    CostPerClick  decimal(19,4)  NOT NULL,
    Spent         decimal(19,4)  NOT NULL CONSTRAINT DF_Placement_Spent DEFAULT (0),
    Impressions   int            NOT NULL CONSTRAINT DF_Placement_Impr DEFAULT (0),
    Clicks        int            NOT NULL CONSTRAINT DF_Placement_Clicks DEFAULT (0),
    StartsAt      datetime2(0)   NOT NULL,
    EndsAt        datetime2(0)   NOT NULL,
    Status        varchar(10)    NOT NULL CONSTRAINT CK_Placement_Status CHECK (Status IN ('Live','Paused','Exhausted','Ended')),
    CONSTRAINT CK_Placement_Spent CHECK (Spent <= Budget),
    CONSTRAINT CK_Placement_Target CHECK ((Type = 'SponsoredListing' AND Gtin IS NOT NULL) OR (Type = 'Pulse' AND CampaignId IS NOT NULL))
);
GO
EXEC security.usp_AddTenantTable 'reviews', 'Review';
EXEC security.usp_AddTenantTable 'reviews', 'ElementScore';
EXEC security.usp_AddTenantTable 'market', 'Seller';
EXEC security.usp_AddTenantTable 'market', 'Offer';
EXEC security.usp_AddTenantTable 'market', 'GroupBuy';
EXEC security.usp_AddTenantTable 'market', 'GroupBuyMember';
EXEC security.usp_AddTenantTable 'media', 'Placement';
GO
