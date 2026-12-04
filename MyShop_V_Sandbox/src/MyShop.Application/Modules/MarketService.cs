using System.Text.Json;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Catalogue;

namespace MyShop.Application.Modules;

/// <summary>S12: element-level ratings ("people like me"), marketplace offers, group buy, retail media placements.</summary>
public sealed class MarketService(IDbFactory db, IPaymentProvider psp, IOutbox outbox, IClock clock)
{
    public async Task<object> ReviewableAsync(RequestContext ctx)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT TOP 20 ol.OrderLineId, ol.Gtin, p.Name, o.OrderNo, et.Elements
            FROM sales.OrderLine ol JOIN sales.[Order] o ON o.OrderId = ol.OrderId JOIN catalog.Product p ON p.Gtin = ol.Gtin
            JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode LEFT JOIN reviews.ElementTemplate et ON et.ClassCode = b.ClassCode
            WHERE o.TenantId = @t AND o.UserId = @uid AND o.Status IN ('Delivered','Collected','Closed') AND ol.UnitPrice > 0
              AND NOT EXISTS (SELECT 1 FROM reviews.Review r WHERE r.OrderLineId = ol.OrderLineId) ORDER BY o.PlacedAt DESC", new { t = ctx.TenantId, uid });
    }

    public sealed record ReviewInput(long OrderLineId, int Overall, string? Body, Dictionary<string, int> Elements, bool ShareTraits, string? SkinType, string? AgeBand);

    /// <summary>Verified buyers only (enforced again by a trigger); traits stored only with consent.</summary>
    public async Task<object> ReviewAsync(RequestContext ctx, ReviewInput r)
    {
        var uid = ctx.RequireUser();
        if (r.Overall is < 1 or > 5 || r.Elements.Values.Any(v => v is < 1 or > 5)) throw new DomainException("score", "Scores are 1 to 5.");
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var line = await c.QuerySingleOrDefaultAsync(@"SELECT ol.Gtin, et.Elements FROM sales.OrderLine ol JOIN sales.[Order] o ON o.OrderId = ol.OrderId
            JOIN catalog.Product p ON p.Gtin = ol.Gtin JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode LEFT JOIN reviews.ElementTemplate et ON et.ClassCode = b.ClassCode
            WHERE o.TenantId = @t AND ol.OrderLineId = @id AND o.UserId = @uid", new { t = ctx.TenantId, id = r.OrderLineId, uid }, tx) ?? throw new NotFoundException("Order line");
        var allowed = line.Elements is null ? [] : JsonSerializer.Deserialize<string[]>((string)line.Elements)!;
        if (r.Elements.Keys.Any(k => !allowed.Contains(k))) throw new DomainException("element", $"Rate only: {string.Join(", ", allowed)}.");
        if (r.ShareTraits)
            await c.ExecuteAsync("UPDATE idn.[User] SET TraitsConsent = 1, SkinType = @SkinType, AgeBand = @AgeBand WHERE UserId = @uid", new { r.SkinType, r.AgeBand, uid }, tx);
        var id = await c.ExecuteScalarAsync<long>(@"INSERT reviews.Review(TenantId, Gtin, UserId, OrderLineId, Overall, Body, SkinType, AgeBand, Status, CreatedAt)
            VALUES (@t, @g, @uid, @OrderLineId, @Overall, @Body, @skin, @age, 'Published', @now); SELECT CAST(SCOPE_IDENTITY() AS bigint);",
            new { t = ctx.TenantId, g = (string)line.Gtin, uid, r.OrderLineId, r.Overall, r.Body, skin = r.ShareTraits ? r.SkinType : null, age = r.ShareTraits ? r.AgeBand : null, now = clock.UtcNow }, tx);
        foreach (var (k, v) in r.Elements)
            await c.ExecuteAsync("INSERT reviews.ElementScore(ReviewId, TenantId, Element, Score) VALUES (@id, @t, @k, @v)", new { id, t = ctx.TenantId, k, v }, tx);
        await Audit.WriteAsync(c, tx, ctx, "review.created", "Review", id);
        await tx.CommitAsync();
        return new { reviewId = id };
    }

    public async Task FlagReviewAsync(RequestContext ctx, long reviewId, string status)
    {
        await using var c = await db.OpenPlatformAsync();
        await using var tx = await c.BeginTransactionAsync();
        var t = await c.QuerySingleOrDefaultAsync<int?>("SELECT TenantId FROM reviews.Review WHERE ReviewId = @reviewId", new { reviewId }, tx) ?? throw new NotFoundException("Review");
        await c.ExecuteAsync("UPDATE reviews.Review SET Status = @status WHERE ReviewId = @reviewId", new { status, reviewId }, tx);
        await Audit.WriteAsync(c, tx, t, ctx.Actor, $"review.{status.ToLowerInvariant()}", "Review", reviewId);
        await tx.CommitAsync();
    }

    public async Task<object> OffersAsync(RequestContext ctx, string gtin, string sort)
    {
        gtin = Gtin.Normalize(gtin);
        await using var c = await db.OpenAsync(ctx);
        var order = sort switch { "speed" => "o.DeliveryDays, o.Price", "rating" => "s.Rating DESC, o.Price", "pickup" => "CASE WHEN s.PickupStoreId IS NULL THEN 1 ELSE 0 END, o.Price", _ => "o.Price, o.DeliveryDays" };
        return await c.QueryAsync($@"SELECT o.OfferId, s.SellerId, s.Name AS Seller, s.Rating, s.IsHouse, o.Price, o.Currency, o.DeliveryDays, o.Stock, st.Name AS PickupStore
            FROM market.Offer o JOIN market.Seller s ON s.SellerId = o.SellerId LEFT JOIN tenant.Store st ON st.StoreId = s.PickupStoreId
            WHERE o.TenantId = @t AND o.Gtin = @gtin AND o.Stock > 0 ORDER BY {order}", new { t = ctx.TenantId, gtin });
    }

    /// <summary>Join a group buy: payment is authorised now and captured at the unlocked price at the deadline.</summary>
    public async Task<object> JoinGroupBuyAsync(RequestContext ctx, int groupBuyId, int qty, string method, string? cardToken)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var g = await c.QuerySingleOrDefaultAsync("SELECT * FROM market.GroupBuy WITH (UPDLOCK) WHERE TenantId = @t AND GroupBuyId = @groupBuyId", new { t = ctx.TenantId, groupBuyId }, tx)
                ?? throw new NotFoundException("Group buy");
        if ((string)g.Status is not ("Open" or "Unlocked") || (DateTime)g.Deadline < clock.UtcNow) throw new DomainException("group_closed", "This group buy has closed.", 409);
        var already = await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM market.GroupBuyMember WHERE GroupBuyId = @groupBuyId AND UserId = @uid", new { groupBuyId, uid }, tx);
        if (already > 0) throw new DomainException("already_joined", "You already joined this group buy.", 409);
        var amount = (decimal)g.RegularPrice * qty;
        var auth = psp.Authorize(method, cardToken, amount, (string)g.Currency, $"gb-{groupBuyId}-{uid}");
        if (auth.Status is "Declined" or "Challenge") throw new DomainException("payment_declined", auth.DeclineReason ?? "Payment needs a card without 3-D Secure for group buys in the sandbox.", 402);
        var now = clock.UtcNow;
        var paymentId = await c.ExecuteScalarAsync<long>(@"INSERT sales.Payment(TenantId, OrderId, Method, Amount, Currency, Status, PspToken, PspReference, CreatedAt, UpdatedAt)
            OUTPUT inserted.PaymentId VALUES (@t, NULL, @method, @amount, @cur, 'Authorized', @cardToken, @ref, @now, @now)",
            new { t = ctx.TenantId, method, amount, cur = (string)g.Currency, cardToken, @ref = auth.PspReference, now }, tx);
        await c.ExecuteAsync("INSERT market.GroupBuyMember(GroupBuyId, TenantId, UserId, Qty, PaymentId, JoinedAt) VALUES (@groupBuyId, @t, @uid, @qty, @paymentId, @now)", new { groupBuyId, t = ctx.TenantId, uid, qty, paymentId, now }, tx);
        var joined = await c.ExecuteScalarAsync<int>("SELECT SUM(Qty) FROM market.GroupBuyMember WHERE GroupBuyId = @groupBuyId", new { groupBuyId }, tx);
        var unlocked = joined >= (int)g.TargetCount;
        if (unlocked && (string)g.Status == "Open")
        {
            await c.ExecuteAsync("UPDATE market.GroupBuy SET Status = 'Unlocked' WHERE GroupBuyId = @groupBuyId", new { groupBuyId }, tx);
            await outbox.EnqueueAsync(c, tx, ctx.TenantId, "GroupBuyUnlocked", new { groupBuyId });
        }
        await Audit.WriteAsync(c, tx, ctx, "groupbuy.joined", "GroupBuy", groupBuyId, new { qty });
        await tx.CommitAsync();
        return new { joined, target = (int)g.TargetCount, unlocked, unlockedPrice = (decimal)g.UnlockedPrice };
    }

    /// <summary>Deadline job: unlocked → capture at the unlocked price; not reached → release the authorisations.</summary>
    public async Task<int> SettleGroupBuysAsync(CancellationToken ct)
    {
        await using var c = await db.OpenPlatformAsync(ct);
        var due = (await c.QueryAsync<(int GroupBuyId, string Status)>("SELECT GroupBuyId, Status FROM market.GroupBuy WHERE Status IN ('Open','Unlocked') AND Deadline <= SYSUTCDATETIME()")).ToList();
        foreach (var g in due)
        {
            await using var tx = await c.BeginTransactionAsync(ct);
            if (g.Status == "Unlocked")
                await c.ExecuteAsync(@"UPDATE p SET Status = 'Captured', Amount = gb.UnlockedPrice * m.Qty, UpdatedAt = SYSUTCDATETIME()
                    FROM sales.Payment p JOIN market.GroupBuyMember m ON m.PaymentId = p.PaymentId JOIN market.GroupBuy gb ON gb.GroupBuyId = m.GroupBuyId WHERE m.GroupBuyId = @id", new { id = g.GroupBuyId }, tx);
            else
                await c.ExecuteAsync(@"UPDATE p SET Status = 'Released', UpdatedAt = SYSUTCDATETIME() FROM sales.Payment p JOIN market.GroupBuyMember m ON m.PaymentId = p.PaymentId WHERE m.GroupBuyId = @id", new { id = g.GroupBuyId }, tx);
            await c.ExecuteAsync("UPDATE market.GroupBuy SET Status = @s WHERE GroupBuyId = @id", new { s = g.Status == "Unlocked" ? "Closed" : "Failed", id = g.GroupBuyId }, tx);
            await tx.CommitAsync(ct);
        }
        return due.Count;
    }

    public async Task<object> PlacementsAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT m.*, p.Name AS Product, c.Title AS Campaign FROM media.Placement m LEFT JOIN catalog.Product p ON p.Gtin = m.Gtin LEFT JOIN pulse.Campaign c ON c.CampaignId = m.CampaignId
            WHERE m.TenantId = @t AND (@brand IS NULL OR m.Brand = @brand) ORDER BY m.PlacementId DESC",
            new { t = ctx.TenantId, brand = ctx.IsPartner ? await c.ExecuteScalarAsync<string?>("SELECT Name FROM sourcing.Partner WHERE PartnerId = @p", new { p = ctx.PartnerId ?? 0 }) : null });
    }

    public sealed record PlacementInput(string Gtin, decimal Budget, decimal CostPerClick, int Days);

    public async Task<object> CreatePlacementAsync(RequestContext ctx, PlacementInput i)
    {
        var gtin = Gtin.Normalize(i.Gtin);
        await using var c = await db.OpenAsync(ctx);
        var brand = await c.ExecuteScalarAsync<string?>("SELECT Name FROM sourcing.Partner WHERE PartnerId = @p", new { p = ctx.PartnerId ?? 0 }) ?? throw new DomainException("partner_required", "Brand partners only.", 403);
        await using var tx = await c.BeginTransactionAsync();
        var now = clock.UtcNow;
        var id = await c.ExecuteScalarAsync<int>(@"INSERT media.Placement(TenantId, Type, Gtin, Brand, Budget, CostPerClick, StartsAt, EndsAt, Status)
            OUTPUT inserted.PlacementId VALUES (@t, 'SponsoredListing', @gtin, @brand, @Budget, @CostPerClick, @now, @ends, 'Live')",
            new { t = ctx.TenantId, gtin, brand, i.Budget, i.CostPerClick, now, ends = now.AddDays(Math.Clamp(i.Days, 1, 90)) }, tx);
        await Audit.WriteAsync(c, tx, ctx, "media.placement.created", "Placement", id, i);
        await tx.CommitAsync();
        return new { placementId = id };
    }
}
