-- S5/S6: rules-based reorder prediction (IForecaster sandbox adapter reads this).
-- next run-out = last purchase date + typical interval for the brick (brick.ReorderDays, default 45 days).
CREATE VIEW sales.vReorderPrediction
AS
SELECT o.TenantId, o.UserId, ol.Gtin, MAX(o.PlacedAt) AS LastPurchasedAt,
       DATEADD(day, ISNULL(MAX(b.ReorderDays), 45), MAX(o.PlacedAt)) AS PredictedRunOut,
       COUNT(DISTINCT o.OrderId) AS TimesBought
FROM sales.[Order] o
JOIN sales.OrderLine ol ON ol.OrderId = o.OrderId
JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode
WHERE o.Status NOT IN ('Cancelled','Refunded')
GROUP BY o.TenantId, o.UserId, ol.Gtin;
GO
