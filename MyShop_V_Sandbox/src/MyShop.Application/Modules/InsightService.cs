using Dapper;

namespace MyShop.Application.Modules;

/// <summary>S13: tenant value-driver KPIs, platform revenue (seven streams), brand insights (k ≥ 20), trust and compliance queue.</summary>
public sealed class InsightService(IDbFactory db)
{
    public const int KAnonymityFloor = 20;

    public async Task<object> TenantKpisAsync(RequestContext ctx, int days)
    {
        await using var c = await db.OpenAsync(ctx);
        var from = DateTime.UtcNow.Date.AddDays(-Math.Clamp(days, 7, 120));
        var daily = await c.QueryAsync("SELECT Day, Orders, ActiveShoppers, Gmv, AvgBasket, LoyaltyCost, PulseVotes, SourcingSavings FROM insight.KpiDaily WHERE TenantId = @t AND Day >= @from ORDER BY Day", new { t = ctx.TenantId, from });
        var tree = await c.QuerySingleAsync(@"SELECT
                (SELECT COUNT(DISTINCT UserId) FROM sales.[Order] WHERE TenantId = @t AND PlacedAt >= @from) AS ActiveShoppers,
                (SELECT CAST(100.0 * SUM(CASE WHEN n > 1 THEN 1 ELSE 0 END) / NULLIF(COUNT(*),0) AS decimal(5,1)) FROM (SELECT UserId, COUNT(*) n FROM sales.[Order] WHERE TenantId = @t AND PlacedAt >= @from GROUP BY UserId) x) AS RepeatRatePct,
                (SELECT CAST(AVG(Total) AS decimal(19,2)) FROM sales.[Order] WHERE TenantId = @t AND PlacedAt >= @from AND Total > 0) AS AvgBasket,
                (SELECT SUM(Total) FROM sales.[Order] WHERE TenantId = @t AND PlacedAt >= @from AND Status NOT IN ('Cancelled')) AS Gmv,
                (SELECT CAST(SUM(l.Points) * MAX(p.PointValue) AS decimal(19,2)) FROM loyalty.Ledger l JOIN loyalty.Program p ON p.TenantId = l.TenantId WHERE l.TenantId = @t AND l.At >= @from AND l.Type IN ('Earn','Bonus') AND ISNULL(l.FundedBy,'Tenant') = 'Tenant') AS LoyaltyCost,
                (SELECT CAST(SUM(l.Points) * MAX(p.PointValue) AS decimal(19,2)) FROM loyalty.Ledger l JOIN loyalty.Program p ON p.TenantId = l.TenantId WHERE l.TenantId = @t AND l.At >= @from AND l.FundedBy = 'Brand') AS BrandFundedRewards,
                (SELECT CAST(100.0 * COUNT(DISTINCT v.UserId) / NULLIF((SELECT COUNT(*) FROM idn.[User] WHERE TenantId = @t AND PersonaCode IS NULL), 0) AS decimal(5,1)) FROM pulse.Vote v WHERE v.TenantId = @t) AS PulseParticipationPct,
                (SELECT ISNULL(SUM(Savings),0) FROM sourcing.PurchaseOrder WHERE TenantId = @t) AS SourcingSavings", new { t = ctx.TenantId, from });
        var topBrands = await c.QueryAsync(@"SELECT TOP 8 ol.Brand, SUM(ol.LineTotal) AS Sales, COUNT(DISTINCT o.UserId) AS Buyers FROM sales.OrderLine ol JOIN sales.[Order] o ON o.OrderId = ol.OrderId
            WHERE o.TenantId = @t AND o.PlacedAt >= @from GROUP BY ol.Brand ORDER BY Sales DESC", new { t = ctx.TenantId, from });
        return new { tree, daily, topBrands, note = "Computed from sandbox data (synthetic activity generator + live demo actions)." };
    }

    public async Task<object> PlatformOverviewAsync(int days)
    {
        await using var c = await db.OpenPlatformAsync();
        var from = DateTime.UtcNow.Date.AddDays(-Math.Clamp(days, 7, 120));
        var tenants = await c.QueryAsync(@"SELECT t.TenantId, t.Code, t.Name, t.Market, t.Currency, t.SubscriptionTier, t.Status, t.CreatedAt, dc.ExpiresAt, dc.LastResetAt, dc.LastResetMs,
                (SELECT SUM(Gmv) FROM insight.KpiDaily k WHERE k.TenantId = t.TenantId AND k.Day >= @from) AS Gmv,
                (SELECT SUM(Orders) FROM insight.KpiDaily k WHERE k.TenantId = t.TenantId AND k.Day >= @from) AS Orders
            FROM platform.Tenant t LEFT JOIN ops.DemoClient dc ON dc.TenantId = t.TenantId WHERE t.Status <> 'Deleted' ORDER BY t.TenantId", new { from });
        var streams = await c.QueryAsync(@"SELECT r.Stream, r.Currency, SUM(r.Amount) AS Amount FROM insight.RevenueStreamDaily r WHERE r.Day >= @from GROUP BY r.Stream, r.Currency ORDER BY r.Currency, Amount DESC", new { from });
        var streamDaily = await c.QueryAsync(@"SELECT r.Day, r.Stream, SUM(r.Amount) AS Amount FROM insight.RevenueStreamDaily r WHERE r.Day >= @from GROUP BY r.Day, r.Stream ORDER BY r.Day", new { from });
        return new { tenants, streams, streamDaily, note = "Seven revenue streams computed from sandbox data with illustrative rates (see guide, section 8)." };
    }

    /// <summary>Anonymised brand view across tenants: element trends and Pulse results, never below k = 20.</summary>
    public async Task<object> BrandInsightsAsync(string? brand)
    {
        await using var c = await db.OpenPlatformAsync();
        var brands = await c.QueryAsync("SELECT DISTINCT Brand FROM insight.vBrandInsight ORDER BY Brand");
        var elements = await c.QueryAsync("SELECT Brand, Element, CAST(AvgScore AS decimal(3,2)) AS AvgScore, MinReviewers FROM insight.vBrandInsight WHERE (@brand IS NULL OR Brand = @brand) ORDER BY Brand, Element", new { brand });
        var trend = await c.QueryAsync(@"SELECT Day, Element, AvgScore, Reviewers FROM insight.BrandTrendDaily WHERE Brand = @brand AND Reviewers >= @k ORDER BY Day", new { brand, k = KAnonymityFloor });
        var pulse = await c.QueryAsync(@"SELECT c.Brand, c.Title, SUM(CASE WHEN v.Answer = 'WouldBuy' THEN 1 ELSE 0 END) AS WouldBuy, SUM(CASE WHEN v.Answer = 'WouldBuyLower' THEN 1 ELSE 0 END) AS WouldBuyLower,
                SUM(CASE WHEN v.Answer = 'NotForMe' THEN 1 ELSE 0 END) AS NotForMe, COUNT(DISTINCT c.TenantId) AS Shops
            FROM pulse.Campaign c JOIN pulse.Vote v ON v.CampaignId = c.CampaignId WHERE (@brand IS NULL OR c.Brand = @brand)
            GROUP BY c.Brand, c.Title HAVING COUNT(DISTINCT v.UserId) >= @k ORDER BY c.Brand", new { brand, k = KAnonymityFloor });
        return new { kAnonymityFloor = KAnonymityFloor, brands, elements, trend, pulse };
    }

    public async Task<object> TrustQueueAsync()
    {
        await using var c = await db.OpenPlatformAsync();
        var votes = await c.QueryAsync(@"SELECT TOP 50 x.VoteId, t.Code AS Tenant, x.RuleCode, x.Reason, x.ExcludedAt, x.Reinstated, c.Title AS Pulse FROM pulse.VoteExclusion x
            JOIN pulse.Vote v ON v.VoteId = x.VoteId JOIN pulse.Campaign c ON c.CampaignId = v.CampaignId JOIN platform.Tenant t ON t.TenantId = x.TenantId ORDER BY x.ExcludedAt DESC");
        var voteSummary = await c.QueryAsync("SELECT RuleCode, Reinstated, COUNT(*) AS Votes FROM pulse.VoteExclusion GROUP BY RuleCode, Reinstated");
        var reviews = await c.QueryAsync(@"SELECT TOP 50 r.ReviewId, t.Code AS Tenant, p.Name AS Product, r.Overall, r.Body, r.Status, r.CreatedAt FROM reviews.Review r
            JOIN platform.Tenant t ON t.TenantId = r.TenantId JOIN catalog.Product p ON p.Gtin = r.Gtin WHERE r.Status = 'Flagged' OR (r.Overall = 1 AND r.Body LIKE '%http%') ORDER BY r.CreatedAt DESC");
        var ruleChanges = await c.QueryAsync("SELECT TOP 30 At, Actor, Action, EntityId, Data FROM audit.AuditLog WHERE Action LIKE 'market-rule.%' ORDER BY AuditId DESC");
        return new { votes, voteSummary, reviews, ruleChanges };
    }

    public async Task<object> AuditSearchAsync(string? tenantCode, string? action, string? actor, int take)
    {
        await using var c = await db.OpenPlatformAsync();
        var rows = await c.QueryAsync(@"SELECT TOP (@take) a.AuditId, t.Code AS Tenant, a.At, a.Actor, a.Action, a.Entity, a.EntityId, a.Data
            FROM audit.AuditLog a LEFT JOIN platform.Tenant t ON t.TenantId = a.TenantId
            WHERE (@tenantCode IS NULL OR t.Code = @tenantCode) AND (@action IS NULL OR a.Action LIKE @action + '%') AND (@actor IS NULL OR a.Actor LIKE '%' + @actor + '%')
            ORDER BY a.AuditId DESC", new { take = Math.Clamp(take, 1, 500), tenantCode, action, actor });
        var broken = await c.ExecuteScalarAsync<long?>("audit.usp_VerifyChain", commandType: System.Data.CommandType.StoredProcedure);
        return new { rows, chainIntact = broken is null, brokenAt = broken };
    }

    public async Task<object> DemoUsageAsync(string? tenantCode)
    {
        await using var c = await db.OpenPlatformAsync();
        return await c.QueryAsync(@"SELECT t.Code AS Tenant, u.PersonaCode, u.Path, COUNT(*) AS Views, MAX(u.At) AS LastSeen FROM ops.DemoUsage u JOIN platform.Tenant t ON t.TenantId = u.TenantId
            WHERE (@tenantCode IS NULL OR t.Code = @tenantCode) GROUP BY t.Code, u.PersonaCode, u.Path ORDER BY t.Code, Views DESC", new { tenantCode });
    }
}
