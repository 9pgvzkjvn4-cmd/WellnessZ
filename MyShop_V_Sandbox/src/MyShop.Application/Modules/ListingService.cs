using System.Globalization;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Catalogue;
using MyShop.Domain.Pricing;

namespace MyShop.Application.Modules;

/// <summary>S4: listings, stores, price lists (application-time temporal prices) and stock.</summary>
public sealed class ListingService(IDbFactory db, ConfigService config, IClock clock)
{
    public async Task<object> StoresAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync("SELECT * FROM tenant.Store WHERE TenantId = @t ORDER BY StoreId", new { t = ctx.TenantId });
    }

    public async Task<object> ListingsAsync(RequestContext ctx, int? family, string? q, int page)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT l.Gtin, p.Name, p.Brand, b.Title AS Brick, f.Title AS Family, l.Status, p.ReferencePrice AS ReferencePriceEur,
                pr.Amount AS OnlinePrice, pr.Currency, pr.OverrideReason,
                (SELECT SUM(s.OnHand) FROM tenant.StockLevel s WHERE s.TenantId = l.TenantId AND s.Gtin = l.Gtin) AS OnHand,
                (SELECT SUM(s.Reserved) FROM tenant.StockLevel s WHERE s.TenantId = l.TenantId AND s.Gtin = l.Gtin) AS Reserved
            FROM tenant.Listing l
            JOIN catalog.Product p ON p.Gtin = l.Gtin
            JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode
            JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode
            JOIN catalog.GpcFamily f ON f.FamilyCode = cl.FamilyCode
            LEFT JOIN tenant.PriceList pl ON pl.TenantId = l.TenantId AND pl.Channel = 'Online'
            LEFT JOIN tenant.Price pr ON pr.PriceListId = pl.PriceListId AND pr.Gtin = l.Gtin AND pr.ValidTo = '9999-12-31'
            WHERE l.TenantId = @t AND (@family IS NULL OR f.FamilyCode = @family) AND (@q IS NULL OR p.Name LIKE '%' + @q + '%' OR p.Brand LIKE '%' + @q + '%' OR l.Gtin = @q)
            ORDER BY p.Name OFFSET @skip ROWS FETCH NEXT 50 ROWS ONLY", new { t = ctx.TenantId, family, q, skip = Math.Max(0, page) * 50 });
    }

    /// <summary>Category manager bulk-lists a whole GPC family. Items hidden by market rules are skipped and reported.</summary>
    public async Task<object> BulkListFamilyAsync(RequestContext ctx, int familyCode)
    {
        TenantAccess.Ensure(ctx, ctx.TenantId);
        var cfg = await config.GetPublishedAsync(ctx.Tenant!);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var now = clock.UtcNow;
        var candidates = (await c.QueryAsync<(string Gtin, decimal ReferencePrice, bool Visible)>(@"
            SELECT p.Gtin, p.ReferencePrice, CASE WHEN v.Gtin IS NULL THEN CAST(0 AS bit) ELSE CAST(1 AS bit) END
            FROM catalog.Product p
            JOIN catalog.GpcBrick b ON b.BrickCode = p.BrickCode JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode
            LEFT JOIN catalog.fn_VisibleInMarket(@country) v ON v.Gtin = p.Gtin
            WHERE cl.FamilyCode = @familyCode AND NOT EXISTS (SELECT 1 FROM tenant.Listing l WHERE l.TenantId = @t AND l.Gtin = p.Gtin)",
            new { familyCode, country = ctx.Tenant!.Market, t = ctx.TenantId }, tx)).ToList();
        var listable = candidates.Where(x => x.Visible).ToList();
        var priceListId = await c.ExecuteScalarAsync<int>("SELECT PriceListId FROM tenant.PriceList WHERE TenantId = @t AND Channel = 'Online'", new { t = ctx.TenantId }, tx);
        foreach (var p in listable)
        {
            await c.ExecuteAsync("INSERT tenant.Listing(TenantId, Gtin, Status, ListedAt, ListedBy) VALUES (@t, @g, 'Active', @now, @actor)", new { t = ctx.TenantId, g = p.Gtin, now, actor = ctx.Actor }, tx);
            await c.ExecuteAsync(@"INSERT tenant.Price(TenantId, PriceListId, Gtin, Amount, Currency, ValidFrom, ChangedBy) VALUES (@t, @pl, @g, @amount, @cur, @now, @actor)",
                new { t = ctx.TenantId, pl = priceListId, g = p.Gtin, amount = MyShop.Domain.Pricing.ReferencePricing.ShelfPrice(p.ReferencePrice, ctx.Tenant.Currency, cfg.Pricing.ReferencePriceMultiplier), cur = ctx.Tenant.Currency, now, actor = ctx.Actor }, tx);
        }
        await Audit.WriteAsync(c, tx, ctx, "listing.bulk", "Listing", familyCode, new { listed = listable.Count, blocked = candidates.Count - listable.Count });
        await tx.CommitAsync();
        return new { listed = listable.Count, blockedByMarketRules = candidates.Count - listable.Count };
    }

    /// <summary>Price change: closes the current row and opens a new one (temporal history kept).</summary>
    public async Task<object> SetPriceAsync(RequestContext ctx, string gtin, decimal amount, string? reason)
    {
        gtin = Gtin.Normalize(gtin);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        await SetPriceInTx(c, tx, ctx, gtin, amount, reason);
        await tx.CommitAsync();
        return new { gtin, amount };
    }

    private async Task SetPriceInTx(System.Data.Common.DbConnection c, System.Data.Common.DbTransaction tx, RequestContext ctx, string gtin, decimal amount, string? reason)
    {
        var refPrice = await c.QuerySingleOrDefaultAsync<decimal?>(@"SELECT p.ReferencePrice FROM tenant.Listing l JOIN catalog.Product p ON p.Gtin = l.Gtin WHERE l.TenantId = @t AND l.Gtin = @gtin", new { t = ctx.TenantId, gtin }, tx)
                       ?? throw new NotFoundException($"Listing {gtin}");
        PriceRules.Validate(amount, MyShop.Domain.Pricing.ReferencePricing.ToLocal(refPrice, ctx.Tenant!.Currency), reason);
        var now = clock.UtcNow;
        var pl = await c.ExecuteScalarAsync<int>("SELECT PriceListId FROM tenant.PriceList WHERE TenantId = @t AND Channel = 'Online'", new { t = ctx.TenantId }, tx);
        var old = await c.QuerySingleOrDefaultAsync<decimal?>("SELECT Amount FROM tenant.Price WITH (UPDLOCK) WHERE PriceListId = @pl AND Gtin = @gtin AND ValidTo = '9999-12-31'", new { pl, gtin }, tx);
        await c.ExecuteAsync("UPDATE tenant.Price SET ValidTo = @now WHERE PriceListId = @pl AND Gtin = @gtin AND ValidTo = '9999-12-31'", new { now, pl, gtin }, tx);
        await c.ExecuteAsync(@"INSERT tenant.Price(TenantId, PriceListId, Gtin, Amount, Currency, ValidFrom, OverrideReason, ChangedBy) VALUES (@t, @pl, @gtin, @amount, @cur, @now, @reason, @actor)",
            new { t = ctx.TenantId, pl, gtin, amount, cur = ctx.Tenant!.Currency, now, reason, actor = ctx.Actor }, tx);
        await Audit.WriteAsync(c, tx, ctx, "price.changed", "Price", gtin, new { old, amount, reason });
    }

    public async Task<object> PriceHistoryAsync(RequestContext ctx, string gtin)
    {
        gtin = Gtin.Normalize(gtin);
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync("SELECT p.Amount, p.Currency, p.ValidFrom, NULLIF(p.ValidTo, '9999-12-31') AS ValidTo, p.OverrideReason, p.ChangedBy, pl.Name AS PriceList FROM tenant.Price p JOIN tenant.PriceList pl ON pl.PriceListId = p.PriceListId WHERE p.TenantId = @t AND p.Gtin = @gtin ORDER BY p.ValidFrom DESC", new { t = ctx.TenantId, gtin });
    }

    /// <summary>CSV price upload (gtin;price;reason). Valid rows are applied; a line-by-line validation report is returned.</summary>
    public async Task<object> UploadPricesCsvAsync(RequestContext ctx, string csv)
    {
        var report = new List<object>();
        int applied = 0, lineNo = 0;
        await using var c = await db.OpenAsync(ctx);
        foreach (var raw in csv.Split('\n'))
        {
            lineNo++;
            var line = raw.Trim();
            if (line.Length == 0 || (lineNo == 1 && line.StartsWith("gtin", StringComparison.OrdinalIgnoreCase))) continue;
            var parts = line.Split(line.Contains(';') ? ';' : ',');
            try
            {
                if (parts.Length < 2) throw new DomainException("csv_columns", "Expected gtin;price[;reason].");
                if (!decimal.TryParse(parts[1], NumberStyles.Number, CultureInfo.InvariantCulture, out var price)) throw new DomainException("csv_price", "Price is not a number.");
                await using var tx = await c.BeginTransactionAsync();
                await SetPriceInTx(c, tx, ctx, Gtin.Normalize(parts[0].Trim()), price, parts.Length > 2 ? parts[2].Trim() : null);
                await tx.CommitAsync();
                applied++;
                report.Add(new { line = lineNo, gtin = parts[0], ok = true, message = "Applied" });
            }
            catch (DomainException ex) { report.Add(new { line = lineNo, gtin = parts.ElementAtOrDefault(0), ok = false, message = ex.Message }); }
        }
        return new { applied, rejected = report.Count - applied, report };
    }

    public async Task<object> StockAsync(RequestContext ctx, int storeId, string? q, bool lowOnly)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT TOP (200) s.Gtin, p.Name, p.Brand, s.OnHand, s.Reserved, s.OnHand - s.Reserved AS Available
            FROM tenant.StockLevel s JOIN catalog.Product p ON p.Gtin = s.Gtin
            WHERE s.TenantId = @t AND s.StoreId = @storeId AND (@q IS NULL OR p.Name LIKE '%' + @q + '%' OR s.Gtin = @q) AND (@lowOnly = 0 OR s.OnHand - s.Reserved < 5)
            ORDER BY s.OnHand - s.Reserved, p.Name", new { t = ctx.TenantId, storeId, q, lowOnly });
    }

    public async Task<object> AdjustStockAsync(RequestContext ctx, int storeId, string gtin, int delta, string reason)
    {
        gtin = Gtin.Normalize(gtin);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var n = await c.ExecuteAsync("UPDATE tenant.StockLevel SET OnHand = OnHand + @delta WHERE TenantId = @t AND StoreId = @storeId AND Gtin = @gtin AND OnHand + @delta >= Reserved",
            new { delta, t = ctx.TenantId, storeId, gtin }, tx);
        if (n == 0) throw new DomainException("stock_adjust", "Stock cannot go below the reserved quantity.", 409);
        await Audit.WriteAsync(c, tx, ctx, "stock.adjusted", "StockLevel", $"{storeId}:{gtin}", new { delta, reason });
        await tx.CommitAsync();
        return new { ok = true };
    }
}
