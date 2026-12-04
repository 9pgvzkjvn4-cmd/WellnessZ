-- S6: cart, checkout, orders, payments, delivery slots, lockers. Money is decimal(19,4) + currency code.
CREATE SCHEMA sales;
GO
CREATE TABLE sales.Cart (
    CartId     uniqueidentifier NOT NULL CONSTRAINT PK_Cart PRIMARY KEY,
    TenantId   int            NOT NULL CONSTRAINT FK_Cart_Tenant REFERENCES platform.Tenant(TenantId),
    UserId     int            NOT NULL CONSTRAINT FK_Cart_User REFERENCES idn.[User](UserId),
    UpdatedAt  datetime2(3)   NOT NULL,
    CONSTRAINT UQ_Cart_User UNIQUE (TenantId, UserId)
);
GO
CREATE TABLE sales.CartLine (
    CartId    uniqueidentifier NOT NULL CONSTRAINT FK_CartLine_Cart REFERENCES sales.Cart(CartId) ON DELETE CASCADE,
    TenantId  int            NOT NULL,
    Gtin      char(14)       NOT NULL,
    OfferId   int            NULL,
    Qty       int            NOT NULL CONSTRAINT CK_CartLine_Qty CHECK (Qty BETWEEN 1 AND 99),
    CONSTRAINT PK_CartLine PRIMARY KEY (CartId, Gtin)
);
GO
CREATE TABLE sales.DeliverySlot (
    SlotId    int IDENTITY(1,1) NOT NULL CONSTRAINT PK_DeliverySlot PRIMARY KEY,
    TenantId  int            NOT NULL CONSTRAINT FK_DeliverySlot_Tenant REFERENCES platform.Tenant(TenantId),
    StoreId   int            NOT NULL CONSTRAINT FK_DeliverySlot_Store REFERENCES tenant.Store(StoreId),
    StartsAt  datetime2(0)   NOT NULL,
    EndsAt    datetime2(0)   NOT NULL,
    Capacity  int            NOT NULL CONSTRAINT CK_Slot_Capacity CHECK (Capacity > 0),
    Booked    int            NOT NULL CONSTRAINT DF_Slot_Booked DEFAULT (0),
    Fee       decimal(19,4)  NOT NULL,
    CONSTRAINT CK_Slot_Booked CHECK (Booked BETWEEN 0 AND Capacity),
    CONSTRAINT CK_Slot_Window CHECK (EndsAt > StartsAt)
);
GO
CREATE TABLE sales.[Order] (
    OrderId         bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Order PRIMARY KEY,
    TenantId        int            NOT NULL CONSTRAINT FK_Order_Tenant REFERENCES platform.Tenant(TenantId),
    OrderNo         varchar(20)    NOT NULL,
    UserId          int            NOT NULL CONSTRAINT FK_Order_User REFERENCES idn.[User](UserId),
    Status          varchar(12)    NOT NULL,
    DeliveryType    varchar(12)    NOT NULL CONSTRAINT CK_Order_Delivery CHECK (DeliveryType IN ('Home','ClickCollect','Locker')),
    StoreId         int            NOT NULL CONSTRAINT FK_Order_Store REFERENCES tenant.Store(StoreId),
    SlotId          int            NULL CONSTRAINT FK_Order_Slot REFERENCES sales.DeliverySlot(SlotId),
    District        nvarchar(80)   NULL,
    Subtotal        decimal(19,4)  NOT NULL,
    Discount        decimal(19,4)  NOT NULL CONSTRAINT DF_Order_Discount DEFAULT (0),
    DeliveryFee     decimal(19,4)  NOT NULL CONSTRAINT DF_Order_DeliveryFee DEFAULT (0),
    Tax             decimal(19,4)  NOT NULL,
    Total           decimal(19,4)  NOT NULL,
    Currency        char(3)        NOT NULL,
    PointsEarned    int            NOT NULL CONSTRAINT DF_Order_PointsEarned DEFAULT (0),
    PointsBurned    int            NOT NULL CONSTRAINT DF_Order_PointsBurned DEFAULT (0),
    IdempotencyKey  varchar(64)    NOT NULL,
    PlacedAt        datetime2(3)   NOT NULL,
    UpdatedAt       datetime2(3)   NOT NULL,
    CONSTRAINT UQ_Order_No UNIQUE (TenantId, OrderNo),
    CONSTRAINT UQ_Order_Idempotency UNIQUE (TenantId, IdempotencyKey),
    CONSTRAINT CK_Order_Status CHECK (Status IN ('Created','Paid','Picking','Ready','Shipped','Delivered','Collected','Closed','Cancelled','Refunded')),
    CONSTRAINT CK_Order_Totals CHECK (Total = Subtotal - Discount + DeliveryFee AND Total >= 0),
    CONSTRAINT CK_Order_Slot CHECK ((DeliveryType = 'Home' AND SlotId IS NOT NULL) OR (DeliveryType <> 'Home'))
);
GO
CREATE INDEX IX_Order_User ON sales.[Order](TenantId, UserId, PlacedAt DESC);
CREATE INDEX IX_Order_Status ON sales.[Order](TenantId, Status) INCLUDE (PlacedAt);
GO
CREATE TABLE sales.OrderLine (
    OrderLineId  bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_OrderLine PRIMARY KEY,
    TenantId     int            NOT NULL,
    OrderId      bigint         NOT NULL CONSTRAINT FK_OrderLine_Order REFERENCES sales.[Order](OrderId),
    Gtin         char(14)       NOT NULL CONSTRAINT FK_OrderLine_Product REFERENCES catalog.Product(Gtin),
    Brand        nvarchar(120)  NOT NULL,
    BrickCode    int            NOT NULL,
    Qty          int            NOT NULL CONSTRAINT CK_OrderLine_Qty CHECK (Qty > 0),
    UnitPrice    decimal(19,4)  NOT NULL CONSTRAINT CK_OrderLine_Price CHECK (UnitPrice >= 0),
    LineTotal    decimal(19,4)  NOT NULL,
    TaxRate      decimal(5,4)   NOT NULL,
    SellerId     int            NULL,
    TakeRate     decimal(5,4)   NULL,
    CONSTRAINT CK_OrderLine_Total CHECK (LineTotal = Qty * UnitPrice)
);
GO
CREATE INDEX IX_OrderLine_Order ON sales.OrderLine(OrderId);
CREATE INDEX IX_OrderLine_Gtin ON sales.OrderLine(TenantId, Gtin);
GO
-- Only PSP tokens are stored; there is no column that can hold a card number.
CREATE TABLE sales.Payment (
    PaymentId      bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Payment PRIMARY KEY,
    TenantId       int            NOT NULL,
    OrderId        bigint         NULL CONSTRAINT FK_Payment_Order REFERENCES sales.[Order](OrderId),
    Method         varchar(16)    NOT NULL,
    Amount         decimal(19,4)  NOT NULL CONSTRAINT CK_Payment_Amount CHECK (Amount >= 0),
    Currency       char(3)        NOT NULL,
    Status         varchar(12)    NOT NULL,
    PspToken       varchar(40)    NULL,
    PspReference   varchar(40)    NULL,
    DeclineReason  varchar(80)    NULL,
    CreatedAt      datetime2(3)   NOT NULL,
    UpdatedAt      datetime2(3)   NOT NULL,
    CONSTRAINT CK_Payment_Method CHECK (Method IN ('Card','Wallet','BNPL','COD','Points','StoreCredit','BankTransfer','Instant','PayAtPickup')),
    CONSTRAINT CK_Payment_Status CHECK (Status IN ('Pending','Challenge','Authorized','Captured','Declined','Refunded','Released')),
    CONSTRAINT CK_Payment_TokenNotPan CHECK (PspToken IS NULL OR PspToken NOT LIKE '%[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]%')
);
GO
CREATE INDEX IX_Payment_Order ON sales.Payment(OrderId);
GO
CREATE TABLE sales.LockerAllocation (
    LockerAllocationId  int IDENTITY(1,1) NOT NULL CONSTRAINT PK_LockerAllocation PRIMARY KEY,
    TenantId            int            NOT NULL,
    StoreId             int            NOT NULL CONSTRAINT FK_Locker_Store REFERENCES tenant.Store(StoreId),
    Compartment         int            NOT NULL CONSTRAINT CK_Locker_Compartment CHECK (Compartment > 0),
    OrderId             bigint         NOT NULL CONSTRAINT FK_Locker_Order REFERENCES sales.[Order](OrderId),
    PickupCode          char(6)        NOT NULL,
    AllocatedAt         datetime2(3)   NOT NULL,
    ReleasedAt          datetime2(3)   NULL
);
GO
-- A compartment holds one parcel at a time.
CREATE UNIQUE INDEX UX_Locker_Busy ON sales.LockerAllocation(StoreId, Compartment) WHERE ReleasedAt IS NULL;
GO
EXEC security.usp_AddTenantTable 'sales', 'Cart';
EXEC security.usp_AddTenantTable 'sales', 'CartLine';
EXEC security.usp_AddTenantTable 'sales', 'DeliverySlot';
EXEC security.usp_AddTenantTable 'sales', 'Order';
EXEC security.usp_AddTenantTable 'sales', 'OrderLine';
EXEC security.usp_AddTenantTable 'sales', 'Payment';
EXEC security.usp_AddTenantTable 'sales', 'LockerAllocation';
GO
