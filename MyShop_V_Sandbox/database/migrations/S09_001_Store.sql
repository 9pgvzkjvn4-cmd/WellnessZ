-- S4: stores, listings, price lists, prices (application-time temporal) and stock. All tenant-owned.
CREATE SCHEMA tenant;
GO
CREATE TABLE tenant.Store (
    StoreId             int IDENTITY(1,1) NOT NULL CONSTRAINT PK_Store PRIMARY KEY,
    TenantId            int            NOT NULL CONSTRAINT FK_Store_Tenant REFERENCES platform.Tenant(TenantId),
    Code                varchar(20)    NOT NULL,
    Name                nvarchar(120)  NOT NULL,
    Type                varchar(12)    NOT NULL CONSTRAINT CK_Store_Type CHECK (Type IN ('Shop','Warehouse','LockerBank')),
    District            nvarchar(80)   NOT NULL,
    Address             nvarchar(200)  NOT NULL,
    Latitude            decimal(9,6)   NOT NULL,
    Longitude           decimal(9,6)   NOT NULL,
    OpeningHours        nvarchar(120)  NOT NULL,
    LockerCompartments  int            NULL,
    CONSTRAINT UQ_Store_Code UNIQUE (TenantId, Code),
    CONSTRAINT CK_Store_Locker CHECK ((Type = 'LockerBank' AND LockerCompartments > 0) OR (Type <> 'LockerBank' AND LockerCompartments IS NULL))
);
GO
CREATE TABLE tenant.Listing (
    TenantId  int           NOT NULL CONSTRAINT FK_Listing_Tenant REFERENCES platform.Tenant(TenantId),
    Gtin      char(14)      NOT NULL CONSTRAINT FK_Listing_Product REFERENCES catalog.Product(Gtin),
    Status    varchar(10)   NOT NULL CONSTRAINT CK_Listing_Status CHECK (Status IN ('Active','Paused')),
    ListedAt  datetime2(3)  NOT NULL,
    ListedBy  nvarchar(120) NOT NULL,
    CONSTRAINT PK_Listing PRIMARY KEY (TenantId, Gtin)
);
GO
CREATE TABLE tenant.PriceList (
    PriceListId  int IDENTITY(1,1) NOT NULL CONSTRAINT PK_PriceList PRIMARY KEY,
    TenantId     int            NOT NULL CONSTRAINT FK_PriceList_Tenant REFERENCES platform.Tenant(TenantId),
    Name         nvarchar(80)   NOT NULL,
    Channel      varchar(10)    NOT NULL CONSTRAINT CK_PriceList_Channel CHECK (Channel IN ('Online','Store')),
    StoreId      int            NULL CONSTRAINT FK_PriceList_Store REFERENCES tenant.Store(StoreId),
    Currency     char(3)        NOT NULL,
    CONSTRAINT CK_PriceList_Store CHECK ((Channel = 'Store' AND StoreId IS NOT NULL) OR (Channel = 'Online' AND StoreId IS NULL))
);
GO
-- Application-time temporal: a price change closes the current row (ValidTo) and inserts a new one.
CREATE TABLE tenant.Price (
    PriceId         bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Price PRIMARY KEY,
    TenantId        int            NOT NULL CONSTRAINT FK_Price_Tenant REFERENCES platform.Tenant(TenantId),
    PriceListId     int            NOT NULL CONSTRAINT FK_Price_PriceList REFERENCES tenant.PriceList(PriceListId),
    Gtin            char(14)       NOT NULL,
    Amount          decimal(19,4)  NOT NULL CONSTRAINT CK_Price_Positive CHECK (Amount > 0),
    Currency        char(3)        NOT NULL,
    ValidFrom       datetime2(3)   NOT NULL,
    ValidTo         datetime2(3)   NOT NULL CONSTRAINT DF_Price_ValidTo DEFAULT ('9999-12-31'),
    OverrideReason  nvarchar(200)  NULL,
    ChangedBy       nvarchar(120)  NOT NULL,
    CONSTRAINT FK_Price_Listing FOREIGN KEY (TenantId, Gtin) REFERENCES tenant.Listing(TenantId, Gtin),
    CONSTRAINT CK_Price_Validity CHECK (ValidTo > ValidFrom)
);
GO
CREATE UNIQUE INDEX UX_Price_Current ON tenant.Price(PriceListId, Gtin) WHERE ValidTo = '9999-12-31';
CREATE INDEX IX_Price_Gtin ON tenant.Price(TenantId, Gtin, ValidTo) INCLUDE (Amount, PriceListId);
GO
CREATE TABLE tenant.StockLevel (
    TenantId  int        NOT NULL CONSTRAINT FK_StockLevel_Tenant REFERENCES platform.Tenant(TenantId),
    StoreId   int        NOT NULL CONSTRAINT FK_StockLevel_Store REFERENCES tenant.Store(StoreId),
    Gtin      char(14)   NOT NULL,
    OnHand    int        NOT NULL CONSTRAINT CK_Stock_OnHand CHECK (OnHand >= 0),
    Reserved  int        NOT NULL CONSTRAINT DF_Stock_Reserved DEFAULT (0) CONSTRAINT CK_Stock_Reserved CHECK (Reserved >= 0),
    RowVer    rowversion NOT NULL,
    CONSTRAINT PK_StockLevel PRIMARY KEY (TenantId, StoreId, Gtin),
    CONSTRAINT CK_Stock_ReservedLeOnHand CHECK (Reserved <= OnHand),
    CONSTRAINT FK_StockLevel_Listing FOREIGN KEY (TenantId, Gtin) REFERENCES tenant.Listing(TenantId, Gtin)
);
GO
EXEC security.usp_AddTenantTable 'tenant', 'Store';
EXEC security.usp_AddTenantTable 'tenant', 'Listing';
EXEC security.usp_AddTenantTable 'tenant', 'PriceList';
EXEC security.usp_AddTenantTable 'tenant', 'Price';
EXEC security.usp_AddTenantTable 'tenant', 'StockLevel';
GO
