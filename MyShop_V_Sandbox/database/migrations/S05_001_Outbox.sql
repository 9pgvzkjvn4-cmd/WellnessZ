-- S0: outbox written in the same transaction as the business change; inbox de-duplication.
CREATE SCHEMA ops;
GO
CREATE TABLE ops.Outbox (
    OutboxId     bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_Outbox PRIMARY KEY,
    MessageId    uniqueidentifier NOT NULL CONSTRAINT DF_Outbox_MessageId DEFAULT (NEWID()),
    TenantId     int            NULL,
    Type         varchar(100)   NOT NULL,
    Payload      nvarchar(max)  NOT NULL CONSTRAINT CK_Outbox_Payload CHECK (ISJSON(Payload) = 1),
    OccurredAt   datetime2(3)   NOT NULL CONSTRAINT DF_Outbox_OccurredAt DEFAULT (SYSUTCDATETIME()),
    ProcessedAt  datetime2(3)   NULL,
    Attempts     int            NOT NULL CONSTRAINT DF_Outbox_Attempts DEFAULT (0),
    LastError    nvarchar(1000) NULL
);
GO
CREATE INDEX IX_Outbox_Pending ON ops.Outbox(OutboxId) WHERE ProcessedAt IS NULL;
GO
CREATE TABLE ops.InboxDedup (
    MessageId    uniqueidentifier NOT NULL,
    Handler      varchar(100)     NOT NULL,
    ProcessedAt  datetime2(3)     NOT NULL CONSTRAINT DF_InboxDedup_At DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT PK_InboxDedup PRIMARY KEY (MessageId, Handler)
);
GO
