-- S1: Demo Inbox. The sandbox IMessageSender writes SMS / WhatsApp / email here instead of sending.
CREATE TABLE ops.DemoMessage (
    MessageId  bigint IDENTITY(1,1) NOT NULL CONSTRAINT PK_DemoMessage PRIMARY KEY,
    TenantId   int            NOT NULL CONSTRAINT FK_DemoMessage_Tenant REFERENCES platform.Tenant(TenantId),
    Channel    varchar(10)    NOT NULL CONSTRAINT CK_DemoMessage_Channel CHECK (Channel IN ('SMS','WhatsApp','Email')),
    Recipient  nvarchar(200)  NOT NULL,
    Subject    nvarchar(200)  NULL,
    Body       nvarchar(2000) NOT NULL,
    CreatedAt  datetime2(3)   NOT NULL CONSTRAINT DF_DemoMessage_CreatedAt DEFAULT (SYSUTCDATETIME())
);
GO
CREATE INDEX IX_DemoMessage_Tenant ON ops.DemoMessage(TenantId, MessageId DESC);
GO
EXEC security.usp_AddTenantTable 'ops', 'DemoMessage';
GO
