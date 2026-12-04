-- S3: market rules hide or age-gate a brick or a GTIN per country. Maintained by the trust and compliance officer.
CREATE TABLE catalog.MarketRule (
    RuleId     int IDENTITY(1,1) NOT NULL CONSTRAINT PK_MarketRule PRIMARY KEY,
    Country    char(2)        NOT NULL,
    BrickCode  int            NULL CONSTRAINT FK_MarketRule_Brick REFERENCES catalog.GpcBrick(BrickCode),
    Gtin       char(14)       NULL CONSTRAINT FK_MarketRule_Product REFERENCES catalog.Product(Gtin),
    Action     varchar(10)    NOT NULL,
    MinAge     int            NULL,
    Reason     nvarchar(300)  NOT NULL,
    CreatedBy  nvarchar(120)  NOT NULL,
    CreatedAt  datetime2(3)   NOT NULL CONSTRAINT DF_MarketRule_CreatedAt DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT CK_MarketRule_Target CHECK ((BrickCode IS NULL AND Gtin IS NOT NULL) OR (BrickCode IS NOT NULL AND Gtin IS NULL)),
    CONSTRAINT CK_MarketRule_Action CHECK (Action IN ('Hide','AgeGate')),
    CONSTRAINT CK_MarketRule_Age CHECK ((Action = 'AgeGate' AND MinAge BETWEEN 1 AND 25) OR (Action = 'Hide' AND MinAge IS NULL))
);
GO
CREATE INDEX IX_MarketRule_Country ON catalog.MarketRule(Country);
GO
-- Products visible in a country: not hidden by a brick or GTIN rule.
CREATE FUNCTION catalog.fn_VisibleInMarket(@Country char(2))
RETURNS TABLE
AS
RETURN
    SELECT p.Gtin
    FROM catalog.Product p
    WHERE NOT EXISTS (SELECT 1 FROM catalog.MarketRule r
                      WHERE r.Country = @Country AND r.Action = 'Hide'
                        AND (r.Gtin = p.Gtin OR r.BrickCode = p.BrickCode));
GO
