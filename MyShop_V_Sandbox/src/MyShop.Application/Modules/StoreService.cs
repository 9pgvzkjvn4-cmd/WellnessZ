using System.Text.Json;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Catalogue;

namespace MyShop.Application.Modules;

/// <summary>S5: storefront read models (branding, home, search with facets, product page, store locator).</summary>
public sealed class StoreService(IDbFactory db, ConfigService config, ISearchIndex search, IForecaster forecaster, IRecommender recommender, IClock clock)
{
    public async Task<object> ConfigAsync(RequestContext ctx)
    {
        var cfg = await config.GetPublishedAsync(ctx.Tenant!);
        return new
        {
            tenant = ctx.Tenant!.Code,
            cfg.DisplayName, cfg.Market, cfg.Brand, cfg.Payments, cfg.Delivery, cfg.Modules, cfg.Partners,
            loyaltyName = cfg.Pricing.LoyaltyName, cfg.Pricing.PointValue,
            attribution = "Product data from Open Beauty Facts (openbeautyfacts.org), licensed under the Open Database Licence (ODbL). Synthetic sandbox items are fictional.",
            searchMode = search.IsFullText ? "full-text" : "like-fallback",
            forecaster = forecaster.Label, recommender = recommender.Label,
        };
    }

    public async Task<object> HomeAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        object? me = null; IReadOnlyList<ReorderPrediction> reorder = [];
        object? nextDelivery = null;
        if (ctx.UserId is int uid)
        {
            reorder = await forecaster.ReorderAsync(c, uid, 4);
            me = await c.QuerySingleOrDefaultAsync(@"SELECT u.DisplayName, b.Balance, b.TierCode, b.LifetimeEarned
                FROM idn.[User] u LEFT JOIN loyalty.vBalance b ON b.UserId = u.UserId AND b.TenantId = @t WHERE u.UserId = @uid", new { t = ctx.TenantId, uid });
            nextDelivery = await c.QueryFirstOrDefaultAsync(@"SELECT TOP 1 o.OrderId, o.OrderNo, o.Status, o.DeliveryType, s.StartsAt AS SlotStart, s.EndsAt AS SlotEnd, st.Name AS StoreName
                FROM sales.[Order] o LEFT JOIN sales.DeliverySlot s ON s.SlotId = o.SlotId JOIN tenant.Store st ON st.StoreId = o.StoreId
                WHERE o.TenantId = @t AND o.UserId = @uid AND o.Status IN ('Paid','Picking','Ready','Shipped') ORDER BY o.PlacedAt DESC", new { t = ctx.TenantId, uid });
        }
        var pulses = await c.QueryAsync(@"SELECT TOP 6 c.CampaignId, c.Title, c.Brand, c.ConceptName, c.Gtin, c.TargetPrice, c.FundedBy, c.EndsAt,
                (SELECT v.Answer FROM pulse.Vote v WHERE v.CampaignId = c.CampaignId AND v.UserId = @uid) AS MyAnswer,
                (SELECT COUNT(*) FROM pulse.Vote v WHERE v.CampaignId = c.CampaignId) AS Votes
            FROM pulse.Campaign c WHERE c.TenantId = @t AND c.Status = 'Live' AND c.EndsAt > @now ORDER BY c.CampaignId DESC",
            new { t = ctx.TenantId, uid = ctx.UserId ?? 0, now = clock.UtcNow });
        var recGtins = await recommender.RecommendAsync(c, ctx.UserId, null, 8);
        var recommended = await CardsAsync(c, ctx, recGtins);
        var groupBuys = await c.QueryAsync(@"SELECT g.GroupBuyId, g.Gtin, p.Name, g.TargetCount, g.RegularPrice, g.UnlockedPrice, g.Currency, g.Deadline, g.Status,
                (SELECT ISNULL(SUM(m.Qty),0) FROM market.GroupBuyMember m WHERE m.GroupBuyId = g.GroupBuyId) AS Joined
            FROM market.GroupBuy g JOIN catalog.Product p ON p.Gtin = g.Gtin WHERE g.TenantId = @t AND g.Status IN ('Open','Unlocked') ORDER BY g.Deadline", new { t = ctx.TenantId });
        return new { me, reorder, nextDelivery, pulses, recommended, groupBuys, forecaster = forecaster.Label };
    }

    public sealed record SearchQuery(string? Q, int? Brick, string? Brand, decimal? Min, decimal? Max, string? Sort, int Page = 0);

    public async Task<object> SearchAsync(RequestContext ctx, SearchQuery sq)
    {
        await using var c = await db.OpenAsync(ctx);
        string? ranks = null;
        if (!string.IsNullOrWhiteSpace(sq.Q))
        {
            var hits = await search.SearchAsync(c, sq.Q, 1000);
            ranks = JsonSerializer.Serialize(hits.Select(h => new { g = h.Gtin, r = h.Rank }));
        }
        const string baseSql = @"
            FROM tenant.Listing l
            JOIN catalog.Product p ON p.Gtin = l.Gtin
            JOIN catalog.fn_VisibleInMarket(@country) v ON v.Gtin = l.Gtin
            JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode
            LEFT JOIN tenant.PriceList pl ON pl.TenantId = l.TenantId AND pl.Channel = 'Online'
            LEFT JOIN tenant.Price pr ON pr.PriceListId = pl.PriceListId AND pr.Gtin = l.Gtin AND pr.ValidTo = '9999-12-31'
            LEFT JOIN OPENJSON(@ranks) WITH (g char(14) '$.g', r int '$.r') rk ON rk.g = l.Gtin
            WHERE l.TenantId = @t AND l.Status = 'Active' AND pr.Amount IS NOT NULL
              AND (@ranks IS NULL OR rk.g IS NOT NULL)
              AND (@brick IS NULL OR p.BrickCode = @brick) AND (@brand IS NULL OR p.Brand = @brand)
              AND (@min IS NULL OR pr.Amount >= @min) AND (@max IS NULL OR pr.Amount <= @max)";
        var args = new { t = ctx.TenantId, country = ctx.Tenant!.Market, ranks, brick = sq.Brick, brand = sq.Brand, min = sq.Min, max = sq.Max, skip = Math.Max(0, sq.Page) * 24 };
        var order = sq.Sort switch { "price_asc" => "pr.Amount", "price_desc" => "pr.Amount DESC", "name" => "p.Name", _ => "ISNULL(rk.r, 0) DESC, p.Name" };
        var items = (await c.QueryAsync($@"SELECT p.Gtin, p.Name, p.Brand, p.Size, b.Title AS Brick, pr.Amount AS Price, pr.Currency,
                (SELECT TOP 1 Url FROM catalog.ProductImage i WHERE i.Gtin = p.Gtin ORDER BY SortOrder) AS ImageUrl,
                (SELECT CAST(AVG(CAST(r.Overall AS decimal(4,2))) AS decimal(3,1)) FROM reviews.Review r WHERE r.TenantId = l.TenantId AND r.Gtin = l.Gtin AND r.Status = 'Published') AS Rating
            {baseSql} ORDER BY {order} OFFSET @skip ROWS FETCH NEXT 24 ROWS ONLY", args)).ToList();
        var total = await c.ExecuteScalarAsync<int>($"SELECT COUNT(*) {baseSql}", args);
        var brands = await c.QueryAsync($"SELECT TOP 12 p.Brand AS Value, COUNT(*) AS Count {baseSql} GROUP BY p.Brand ORDER BY COUNT(*) DESC", args);
        var bricks = await c.QueryAsync($"SELECT TOP 12 p.BrickCode AS Value, MAX(b.Title) AS Label, COUNT(*) AS Count {baseSql} GROUP BY p.BrickCode ORDER BY COUNT(*) DESC", args);
        var prices = await c.QueryAsync($@"SELECT Band AS Value, COUNT(*) AS Count FROM (SELECT CASE WHEN pr.Amount < 10 THEN '0-10' WHEN pr.Amount < 25 THEN '10-25' WHEN pr.Amount < 50 THEN '25-50' ELSE '50+' END AS Band {baseSql}) x GROUP BY Band", args);

        // Retail media: sponsored listings relevant to the result set, always labelled "Sponsored".
        var sponsored = (await c.QueryAsync($@"SELECT TOP 2 m.PlacementId, p.Gtin, p.Name, p.Brand, p.Size, b.Title AS Brick, pr.Amount AS Price, pr.Currency,
                (SELECT TOP 1 Url FROM catalog.ProductImage i WHERE i.Gtin = p.Gtin ORDER BY SortOrder) AS ImageUrl, CAST(NULL AS decimal(3,1)) AS Rating
            FROM media.Placement m JOIN tenant.Listing l ON l.TenantId = m.TenantId AND l.Gtin = m.Gtin
            JOIN catalog.Product p ON p.Gtin = l.Gtin JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode
            JOIN catalog.fn_VisibleInMarket(@country) v ON v.Gtin = l.Gtin
            JOIN tenant.PriceList pl ON pl.TenantId = l.TenantId AND pl.Channel = 'Online'
            JOIN tenant.Price pr ON pr.PriceListId = pl.PriceListId AND pr.Gtin = l.Gtin AND pr.ValidTo = '9999-12-31'
            WHERE m.TenantId = @t AND m.Type = 'SponsoredListing' AND m.Status = 'Live' AND m.StartsAt <= SYSUTCDATETIME() AND m.EndsAt > SYSUTCDATETIME()
              AND (@brick IS NULL OR p.BrickCode = @brick)
              AND (@ranks IS NULL OR EXISTS (SELECT 1 FROM OPENJSON(@ranks) WITH (g char(14) '$.g') x JOIN catalog.Product px ON px.Gtin = x.g WHERE px.BrickCode = p.BrickCode))
            ORDER BY m.CostPerClick DESC, m.PlacementId", args)).ToList();
        if (sponsored.Count > 0 && sq.Page == 0)
            await c.ExecuteAsync("UPDATE media.Placement SET Impressions = Impressions + 1 WHERE PlacementId IN @ids", new { ids = sponsored.Select(s => (int)s.PlacementId) });
        return new { total, items, sponsored = sq.Page == 0 ? sponsored : [], facets = new { brands, bricks, prices }, searchMode = search.IsFullText ? "full-text" : "like-fallback" };
    }

    public async Task<object> ProductAsync(RequestContext ctx, string gtin, bool likeMe)
    {
        gtin = Gtin.Normalize(gtin);
        await using var c = await db.OpenAsync(ctx);
        var p = await c.QuerySingleOrDefaultAsync(@"SELECT p.Gtin, p.Name, p.Brand, p.Size, p.Description, p.BrickCode, b.Title AS Brick, cl.ClassCode, cl.Title AS Class, p.Source,
                a.Ingredients, a.Allergens, a.Certifications, pr.Amount AS Price, pr.Currency, l.Status,
                (SELECT TOP 1 r.MinAge FROM catalog.MarketRule r WHERE r.Country = @country AND r.Action = 'AgeGate' AND (r.Gtin = p.Gtin OR r.BrickCode = p.BrickCode)) AS MinAge
            FROM tenant.Listing l JOIN catalog.Product p ON p.Gtin = l.Gtin
            JOIN catalog.fn_VisibleInMarket(@country) v ON v.Gtin = l.Gtin
            JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode
            LEFT JOIN catalog.ProductAttribute a ON a.Gtin = p.Gtin
            LEFT JOIN tenant.PriceList pl ON pl.TenantId = l.TenantId AND pl.Channel = 'Online'
            LEFT JOIN tenant.Price pr ON pr.PriceListId = pl.PriceListId AND pr.Gtin = l.Gtin AND pr.ValidTo = '9999-12-31'
            WHERE l.TenantId = @t AND l.Gtin = @gtin", new { t = ctx.TenantId, gtin, country = ctx.Tenant!.Market })
            ?? throw new NotFoundException("Product");
        var images = await c.QueryAsync("SELECT Url, Attribution FROM catalog.ProductImage WHERE Gtin = @gtin ORDER BY SortOrder", new { gtin });
        var stock = await c.QueryAsync(@"SELECT s.StoreId, st.Name, st.Type, s.OnHand - s.Reserved AS Available FROM tenant.StockLevel s JOIN tenant.Store st ON st.StoreId = s.StoreId
            WHERE s.TenantId = @t AND s.Gtin = @gtin ORDER BY st.StoreId", new { t = ctx.TenantId, gtin });
        var offers = await c.QueryAsync(@"SELECT o.OfferId, s.Name AS Seller, s.Rating, s.IsHouse, o.Price, o.Currency, o.DeliveryDays, o.Stock, st.Name AS PickupStore
            FROM market.Offer o JOIN market.Seller s ON s.SellerId = o.SellerId LEFT JOIN tenant.Store st ON st.StoreId = s.PickupStoreId
            WHERE o.TenantId = @t AND o.Gtin = @gtin AND o.Stock > 0 ORDER BY o.Price", new { t = ctx.TenantId, gtin });
        var template = await c.QuerySingleOrDefaultAsync<string>("SELECT Elements FROM reviews.ElementTemplate WHERE ClassCode = @cc", new { cc = (int)p.ClassCode });
        // "People like me": optional traits stored with consent.
        var me = ctx.UserId is int uid ? await c.QuerySingleOrDefaultAsync("SELECT SkinType, AgeBand, TraitsConsent FROM idn.[User] WHERE UserId = @uid", new { uid }) : null;
        string? skin = likeMe ? (string?)me?.SkinType : null; string? age = likeMe ? (string?)me?.AgeBand : null;
        const string filter = "r.TenantId = @t AND r.Gtin = @gtin AND r.Status = 'Published' AND (@skin IS NULL OR r.SkinType = @skin) AND (@age IS NULL OR r.AgeBand = @age)";
        var elementScores = await c.QueryAsync($@"SELECT es.Element, CAST(AVG(CAST(es.Score AS decimal(4,2))) AS decimal(3,1)) AS Score, COUNT(*) AS Ratings
            FROM reviews.Review r JOIN reviews.ElementScore es ON es.ReviewId = r.ReviewId WHERE {filter} GROUP BY es.Element ORDER BY es.Element",
            new { t = ctx.TenantId, gtin, skin, age });
        var summary = await c.QuerySingleAsync($@"SELECT COUNT(*) AS Reviews, CAST(AVG(CAST(r.Overall AS decimal(4,2))) AS decimal(3,1)) AS Overall FROM reviews.Review r WHERE {filter}",
            new { t = ctx.TenantId, gtin, skin, age });
        var reviews = await c.QueryAsync($@"SELECT TOP 6 r.Overall, r.Body, r.SkinType, r.AgeBand, r.CreatedAt, u.DisplayName FROM reviews.Review r JOIN idn.[User] u ON u.UserId = r.UserId
            WHERE {filter} ORDER BY r.CreatedAt DESC", new { t = ctx.TenantId, gtin, skin, age });
        var groupBuy = await c.QueryFirstOrDefaultAsync(@"SELECT g.GroupBuyId, g.TargetCount, g.RegularPrice, g.UnlockedPrice, g.Currency, g.Deadline, g.Status,
                (SELECT ISNULL(SUM(m.Qty),0) FROM market.GroupBuyMember m WHERE m.GroupBuyId = g.GroupBuyId) AS Joined,
                (SELECT COUNT(*) FROM market.GroupBuyMember m WHERE m.GroupBuyId = g.GroupBuyId AND m.UserId = @uid) AS IJoined
            FROM market.GroupBuy g WHERE g.TenantId = @t AND g.Gtin = @gtin AND g.Status IN ('Open','Unlocked')", new { t = ctx.TenantId, gtin, uid = ctx.UserId ?? 0 });
        var similar = await CardsAsync(c, ctx, await recommender.RecommendAsync(c, ctx.UserId, gtin, 6));
        return new
        {
            product = p, images, stock, offers, groupBuy, similar,
            ratings = new { elements = template is null ? [] : JsonSerializer.Deserialize<string[]>(template), elementScores, summary, reviews,
                            likeMe = likeMe && skin is not null, myTraits = me is null ? null : new { me.SkinType, me.AgeBand, me.TraitsConsent } },
        };
    }

    public async Task<IReadOnlyList<dynamic>> CardsAsync(System.Data.Common.DbConnection c, RequestContext ctx, IReadOnlyList<string> gtins)
    {
        if (gtins.Count == 0) return [];
        return (await c.QueryAsync(@"SELECT p.Gtin, p.Name, p.Brand, p.Size, pr.Amount AS Price, pr.Currency,
                (SELECT TOP 1 Url FROM catalog.ProductImage i WHERE i.Gtin = p.Gtin ORDER BY SortOrder) AS ImageUrl
            FROM tenant.Listing l JOIN catalog.Product p ON p.Gtin = l.Gtin
            JOIN catalog.fn_VisibleInMarket(@country) v ON v.Gtin = l.Gtin
            JOIN tenant.PriceList pl ON pl.TenantId = l.TenantId AND pl.Channel = 'Online'
            JOIN tenant.Price pr ON pr.PriceListId = pl.PriceListId AND pr.Gtin = l.Gtin AND pr.ValidTo = '9999-12-31'
            WHERE l.TenantId = @t AND l.Status = 'Active' AND l.Gtin IN @gtins", new { t = ctx.TenantId, country = ctx.Tenant!.Market, gtins })).ToList();
    }

    public async Task<object> StoresAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync("SELECT StoreId, Name, Type, District, Address, Latitude, Longitude, OpeningHours, LockerCompartments FROM tenant.Store WHERE TenantId = @t ORDER BY StoreId", new { t = ctx.TenantId });
    }

    public async Task SponsoredClickAsync(RequestContext ctx, int placementId)
    {
        await using var c = await db.OpenAsync(ctx);
        await c.ExecuteAsync(@"UPDATE media.Placement SET Clicks = Clicks + 1, Spent = Spent + CostPerClick,
                Status = CASE WHEN Spent + 2 * CostPerClick > Budget THEN 'Exhausted' ELSE Status END
            WHERE TenantId = @t AND PlacementId = @placementId AND Status = 'Live' AND Spent + CostPerClick <= Budget", new { t = ctx.TenantId, placementId });
    }
}
