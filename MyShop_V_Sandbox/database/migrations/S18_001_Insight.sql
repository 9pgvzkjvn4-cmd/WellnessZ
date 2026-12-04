-- S13: insights. Summary tables refreshed every 5 minutes by the InsightRefresh worker (insight.usp_Refresh).
CREATE SCHEMA insight;
GO
CREATE TABLE insight.KpiDaily (
    TenantId            int            NOT NULL,
    Day                 date           NOT NULL,
    Orders              int            NOT NULL,
    ActiveShoppers      int            NOT NULL,
    RepeatShoppers      int            NOT NULL,
    Gmv                 decimal(19,4)  NOT NULL,
    AvgBasket           decimal(19,4)  NOT NULL,
    LoyaltyCost         decimal(19,4)  NOT NULL,
    PulseVotes          int            NOT NULL,
    SourcingSavings     decimal(19,4)  NOT NULL,
    CONSTRAINT PK_KpiDaily PRIMARY KEY (TenantId, Day)
);
GO
-- Cross-tenant and anonymised: no tenant or account identifiers.
CREATE TABLE insight.BrandTrendDaily (
    Day        date           NOT NULL,
    Brand      nvarchar(120)  NOT NULL,
    Element    nvarchar(40)   NOT NULL,
    AvgScore   decimal(4,2)   NOT NULL,
    Reviewers  int            NOT NULL,
    CONSTRAINT PK_BrandTrendDaily PRIMARY KEY (Day, Brand, Element)
);
GO
CREATE TABLE insight.RevenueStreamDaily (
    Day       date           NOT NULL,
    TenantId  int            NOT NULL,
    Stream    varchar(24)    NOT NULL CONSTRAINT CK_Revenue_Stream CHECK (Stream IN ('Subscriptions','RetailMedia','TakeRate','Insights','SourcingFees','FulfilmentPayment','PremiumMembership')),
    Amount    decimal(19,4)  NOT NULL,
    Currency  char(3)        NOT NULL,
    CONSTRAINT PK_RevenueStreamDaily PRIMARY KEY (Day, TenantId, Stream)
);
GO
EXEC security.usp_AddTenantTable 'insight', 'KpiDaily';
GO
-- Brand insight with a k-anonymity floor of 20 distinct reviewers.
CREATE VIEW insight.vBrandInsight
AS
SELECT Brand, Element, AVG(AvgScore) AS AvgScore, MIN(Reviewers) AS MinReviewers, MAX(Day) AS LastDay
FROM insight.BrandTrendDaily
WHERE Reviewers >= 20
GROUP BY Brand, Element;
GO
CREATE PROCEDURE insight.usp_Refresh @Days int = 120
AS
BEGIN
    SET NOCOUNT ON; SET XACT_ABORT ON;
    DECLARE @from date = DATEADD(day, -@Days, CAST(SYSUTCDATETIME() AS date));
    BEGIN TRAN;
    DELETE insight.KpiDaily WHERE Day >= @from;
    INSERT insight.KpiDaily(TenantId, Day, Orders, ActiveShoppers, RepeatShoppers, Gmv, AvgBasket, LoyaltyCost, PulseVotes, SourcingSavings)
    SELECT d.TenantId, d.Day, d.Orders, d.Shoppers,
           (SELECT COUNT(DISTINCT o2.UserId) FROM sales.[Order] o2
             WHERE o2.TenantId = d.TenantId AND CAST(o2.PlacedAt AS date) = d.Day
               AND EXISTS (SELECT 1 FROM sales.[Order] o3 WHERE o3.TenantId = o2.TenantId AND o3.UserId = o2.UserId AND o3.PlacedAt < o2.PlacedAt)),
           d.Gmv, CASE WHEN d.Orders = 0 THEN 0 ELSE d.Gmv / d.Orders END,
           ISNULL((SELECT SUM(l.Points) * MAX(p.PointValue) FROM loyalty.Ledger l JOIN loyalty.Program p ON p.TenantId = l.TenantId
                    WHERE l.TenantId = d.TenantId AND CAST(l.At AS date) = d.Day AND l.Type IN ('Earn','Bonus') AND ISNULL(l.FundedBy,'Tenant') = 'Tenant'), 0),
           ISNULL((SELECT COUNT(*) FROM pulse.Vote v WHERE v.TenantId = d.TenantId AND CAST(v.VotedAt AS date) = d.Day), 0),
           ISNULL((SELECT SUM(po.Savings) FROM sourcing.PurchaseOrder po WHERE po.TenantId = d.TenantId AND CAST(po.IssuedAt AS date) = d.Day), 0)
    FROM (SELECT o.TenantId, CAST(o.PlacedAt AS date) AS Day, COUNT(*) AS Orders, COUNT(DISTINCT o.UserId) AS Shoppers, SUM(o.Total) AS Gmv
          FROM sales.[Order] o WHERE o.PlacedAt >= @from AND o.Status NOT IN ('Cancelled')
          GROUP BY o.TenantId, CAST(o.PlacedAt AS date)) d;

    DELETE insight.BrandTrendDaily WHERE Day >= @from;
    INSERT insight.BrandTrendDaily(Day, Brand, Element, AvgScore, Reviewers)
    SELECT CAST(r.CreatedAt AS date), p.Brand, es.Element, AVG(CAST(es.Score AS decimal(4,2))), COUNT(DISTINCT CONCAT(r.TenantId, ':', r.UserId))
    FROM reviews.Review r
    JOIN reviews.ElementScore es ON es.ReviewId = r.ReviewId
    JOIN catalog.Product p ON p.Gtin = r.Gtin
    WHERE r.Status = 'Published' AND r.CreatedAt >= @from
    GROUP BY CAST(r.CreatedAt AS date), p.Brand, es.Element;

    -- Brand trends are daily; also keep a rolling 30-day roll-up row per brand on the last day so the
    -- k-anonymity floor applies to a meaningful population.
    ;WITH roll AS (
        SELECT p.Brand, es.Element, AVG(CAST(es.Score AS decimal(4,2))) AS AvgScore, COUNT(DISTINCT CONCAT(r.TenantId, ':', r.UserId)) AS Reviewers
        FROM reviews.Review r JOIN reviews.ElementScore es ON es.ReviewId = r.ReviewId JOIN catalog.Product p ON p.Gtin = r.Gtin
        WHERE r.Status = 'Published' AND r.CreatedAt >= DATEADD(day, -30, SYSUTCDATETIME())
        GROUP BY p.Brand, es.Element)
    MERGE insight.BrandTrendDaily AS t
    USING (SELECT CAST(SYSUTCDATETIME() AS date) AS Day, Brand, Element, AvgScore, Reviewers FROM roll) AS s
       ON t.Day = s.Day AND t.Brand = s.Brand AND t.Element = s.Element
    WHEN MATCHED THEN UPDATE SET AvgScore = s.AvgScore, Reviewers = s.Reviewers
    WHEN NOT MATCHED THEN INSERT (Day, Brand, Element, AvgScore, Reviewers) VALUES (s.Day, s.Brand, s.Element, s.AvgScore, s.Reviewers);

    DELETE insight.RevenueStreamDaily WHERE Day >= @from;
    -- Seven revenue streams, computed from sandbox data with the illustrative rates in config (documented in the guide).
    INSERT insight.RevenueStreamDaily(Day, TenantId, Stream, Amount, Currency)
    SELECT k.Day, k.TenantId, s.Stream, s.Amount, t.Currency
    FROM insight.KpiDaily k
    JOIN platform.Tenant t ON t.TenantId = k.TenantId
    CROSS APPLY (VALUES
        ('Subscriptions', CASE t.SubscriptionTier WHEN 'Starter' THEN 10 WHEN 'Growth' THEN 33 ELSE 100 END),
        ('RetailMedia', ISNULL((SELECT SUM(pl.Spent) / NULLIF(DATEDIFF(day, MIN(pl.StartsAt), MAX(pl.EndsAt)), 0) FROM media.Placement pl WHERE pl.TenantId = k.TenantId), 0)),
        ('TakeRate', ISNULL((SELECT SUM(ol.LineTotal * ol.TakeRate) FROM sales.OrderLine ol JOIN sales.[Order] o ON o.OrderId = ol.OrderId
                              WHERE o.TenantId = k.TenantId AND CAST(o.PlacedAt AS date) = k.Day AND ol.TakeRate IS NOT NULL), 0)),
        ('Insights', 5.0),
        ('SourcingFees', k.SourcingSavings * 0.10),
        ('FulfilmentPayment', k.Gmv * 0.012),
        ('PremiumMembership', ISNULL((SELECT COUNT(*) FROM loyalty.Account a WHERE a.TenantId = k.TenantId AND a.TierCode = 'GOLD'), 0) * 0.10)
    ) s(Stream, Amount)
    WHERE k.Day >= @from;
    COMMIT;
END;
GO
