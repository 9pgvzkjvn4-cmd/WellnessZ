using Dapper;
using MyShop.Domain;
using MyShop.Domain.Catalogue;

namespace MyShop.Application.Modules;

public sealed class CatalogService(IDbFactory db, ISearchIndex search)
{
    public async Task<object> TreeAsync()
    {
        await using var c = await db.OpenGlobalAsync();
        var segments = await c.QueryAsync("SELECT SegmentCode, Title, IsMedicine FROM catalog.GpcSegment ORDER BY SegmentCode");
        var families = await c.QueryAsync("SELECT FamilyCode, SegmentCode, Title FROM catalog.GpcFamily ORDER BY FamilyCode");
        var classes = await c.QueryAsync("SELECT ClassCode, FamilyCode, Title FROM catalog.GpcClass ORDER BY ClassCode");
        var bricks = await c.QueryAsync(@"SELECT b.BrickCode, b.ClassCode, b.Title, b.IsMedicine, COUNT(p.Gtin) AS Products
            FROM catalog.GpcBrick b LEFT JOIN catalog.Product p ON p.BrickCode = b.BrickCode GROUP BY b.BrickCode, b.ClassCode, b.Title, b.IsMedicine ORDER BY b.BrickCode");
        return new { segments, families, classes, bricks, attribution = "Product data: Open Beauty Facts (ODbL) and MyShop synthetic sandbox items." };
    }

    public async Task<object> ProductsAsync(string? q, int? brick, string? country, int page)
    {
        await using var c = await db.OpenGlobalAsync();
        IEnumerable<string>? gtins = null;
        if (!string.IsNullOrWhiteSpace(q)) gtins = (await search.SearchAsync(c, q, 500)).Select(x => x.Gtin).ToList();
        var rows = await c.QueryAsync(@"SELECT p.Gtin, p.Name, p.Brand, p.BrickCode, b.Title AS Brick, p.Size, p.ReferencePrice, p.Source,
                (SELECT TOP 1 Url FROM catalog.ProductImage i WHERE i.Gtin = p.Gtin ORDER BY SortOrder) AS ImageUrl,
                CASE WHEN @country IS NULL THEN NULL WHEN EXISTS (SELECT 1 FROM catalog.fn_VisibleInMarket(@country) v WHERE v.Gtin = p.Gtin) THEN 1 ELSE 0 END AS VisibleInMarket
            FROM catalog.Product p JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode
            WHERE (@brick IS NULL OR p.BrickCode = @brick) AND (@hasQ = 0 OR p.Gtin IN @gtins)
            ORDER BY p.Name OFFSET @skip ROWS FETCH NEXT 50 ROWS ONLY",
            new { brick, country, hasQ = gtins is null ? 0 : 1, gtins = (gtins ?? ["x"]).DefaultIfEmpty("x"), skip = Math.Max(0, page) * 50 });
        return rows;
    }

    public async Task<object> ProductAsync(string gtin)
    {
        gtin = Gtin.Normalize(gtin);
        await using var c = await db.OpenGlobalAsync();
        var p = await c.QuerySingleOrDefaultAsync(@"SELECT p.*, b.Title AS Brick, a.Ingredients, a.Allergens, a.AgeMinMonths, a.AgeMaxMonths, a.Certifications
            FROM catalog.Product p JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode LEFT JOIN catalog.ProductAttribute a ON a.Gtin = p.Gtin WHERE p.Gtin = @gtin", new { gtin })
            ?? throw new NotFoundException($"GTIN {gtin}");
        var images = await c.QueryAsync("SELECT Url, Attribution FROM catalog.ProductImage WHERE Gtin = @gtin ORDER BY SortOrder", new { gtin });
        var rules = await c.QueryAsync("SELECT Country, Action, MinAge, Reason FROM catalog.MarketRule WHERE Gtin = @gtin OR BrickCode = @b", new { gtin, b = (int)p.BrickCode });
        return new { product = p, images, marketRules = rules };
    }

    public async Task<object> MarketRulesAsync()
    {
        await using var c = await db.OpenGlobalAsync();
        return await c.QueryAsync(@"SELECT r.*, b.Title AS Brick, p.Name AS Product FROM catalog.MarketRule r
            LEFT JOIN catalog.GpcBrick b ON b.BrickCode = r.BrickCode LEFT JOIN catalog.Product p ON p.Gtin = r.Gtin ORDER BY r.Country, r.RuleId");
    }

    public sealed record MarketRuleInput(string Country, int? BrickCode, string? Gtin, string Action, int? MinAge, string Reason);

    public async Task<object> CreateMarketRuleAsync(RequestContext ctx, MarketRuleInput r)
    {
        if (string.IsNullOrWhiteSpace(r.Reason)) throw new DomainException("reason_required", "A market rule needs a reason.");
        if ((r.BrickCode is null) == (r.Gtin is null)) throw new DomainException("rule_target", "Target either a brick or a GTIN.");
        var gtin = r.Gtin is null ? null : Gtin.Normalize(r.Gtin);
        await using var c = await db.OpenPlatformAsync();
        await using var tx = await c.BeginTransactionAsync();
        var id = await c.ExecuteScalarAsync<int>(@"INSERT catalog.MarketRule(Country, BrickCode, Gtin, Action, MinAge, Reason, CreatedBy)
            OUTPUT inserted.RuleId VALUES (@Country, @BrickCode, @gtin, @Action, @MinAge, @Reason, @actor)",
            new { Country = r.Country.ToUpperInvariant(), r.BrickCode, gtin, r.Action, r.MinAge, r.Reason, actor = ctx.Actor }, tx);
        await Audit.WriteAsync(c, tx, null, ctx.Actor, "market-rule.created", "MarketRule", id, r);
        await tx.CommitAsync();
        return new { ruleId = id };
    }

    public async Task DeleteMarketRuleAsync(RequestContext ctx, int ruleId)
    {
        await using var c = await db.OpenPlatformAsync();
        await using var tx = await c.BeginTransactionAsync();
        var n = await c.ExecuteAsync("DELETE catalog.MarketRule WHERE RuleId = @ruleId", new { ruleId }, tx);
        if (n == 0) throw new NotFoundException($"Market rule {ruleId}");
        await Audit.WriteAsync(c, tx, null, ctx.Actor, "market-rule.deleted", "MarketRule", ruleId);
        await tx.CommitAsync();
    }
}
