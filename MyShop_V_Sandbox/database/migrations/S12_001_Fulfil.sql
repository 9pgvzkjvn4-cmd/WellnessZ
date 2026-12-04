-- S7: fulfilment and delivery. Transitions are validated by the domain state machine; the check constraints
-- guarantee that only known states are stored.
CREATE SCHEMA fulfil;
GO
CREATE TABLE fulfil.PickTask (
    PickTaskId      bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_PickTask PRIMARY KEY,
    TenantId        int            NOT NULL,
    OrderId         bigint         NOT NULL CONSTRAINT FK_PickTask_Order REFERENCES sales.[Order](OrderId),
    StoreId         int            NOT NULL CONSTRAINT FK_PickTask_Store REFERENCES tenant.Store(StoreId),
    Status          varchar(12)    NOT NULL CONSTRAINT CK_PickTask_Status CHECK (Status IN ('Open','Picked','Packed','Ready','HandedOver')),
    CollectionCode  char(6)        NULL,
    UpdatedAt       datetime2(3)   NOT NULL,
    UpdatedBy       nvarchar(120)  NULL,
    CONSTRAINT UQ_PickTask_Order UNIQUE (OrderId)
);
GO
CREATE TABLE fulfil.Shipment (
    ShipmentId    bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Shipment PRIMARY KEY,
    TenantId      int            NOT NULL,
    OrderId       bigint         NOT NULL CONSTRAINT FK_Shipment_Order REFERENCES sales.[Order](OrderId),
    RiderUserId   int            NULL CONSTRAINT FK_Shipment_Rider REFERENCES idn.[User](UserId),
    Status        varchar(12)    NOT NULL CONSTRAINT CK_Shipment_Status CHECK (Status IN ('Created','Assigned','PickedUp','InTransit','Delivered','Failed')),
    Simulated     bit            NOT NULL CONSTRAINT DF_Shipment_Simulated DEFAULT (0),
    ProofPhoto    nvarchar(300)  NULL,
    CreatedAt     datetime2(3)   NOT NULL,
    UpdatedAt     datetime2(3)   NOT NULL,
    CONSTRAINT UQ_Shipment_Order UNIQUE (OrderId),
    CONSTRAINT CK_Shipment_Rider CHECK (Status IN ('Created') OR RiderUserId IS NOT NULL OR Simulated = 1)
);
GO
CREATE TABLE fulfil.ShipmentEvent (
    EventId     bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_ShipmentEvent PRIMARY KEY,
    TenantId    int            NOT NULL,
    ShipmentId  bigint         NOT NULL CONSTRAINT FK_ShipmentEvent_Shipment REFERENCES fulfil.Shipment(ShipmentId),
    Status      varchar(12)    NOT NULL,
    At          datetime2(3)   NOT NULL,
    Note        nvarchar(200)  NULL
);
GO
CREATE INDEX IX_ShipmentEvent_Shipment ON fulfil.ShipmentEvent(ShipmentId, At);
GO
EXEC security.usp_AddTenantTable 'fulfil', 'PickTask';
EXEC security.usp_AddTenantTable 'fulfil', 'Shipment';
EXEC security.usp_AddTenantTable 'fulfil', 'ShipmentEvent';
GO
