using System.Security.Cryptography;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Returns;

namespace MyShop.Application.Modules;

/// <summary>S9: returns and replacements driven by the tenant's policy template.</summary>
public sealed class ReturnsService(IDbFactory db, ConfigService config, IFileStore files, IOutbox outbox, IClock clock)
{
    private static readonly int[] HygieneFamilies = [91010000, 91030000, 91040000, 91050000, 91060000];

    public async Task<object> OptionsAsync(RequestContext ctx, long orderId, string reason, bool opened)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        var o = await c.QuerySingleOrDefaultAsync("SELECT OrderId, UserId, Status, UpdatedAt FROM sales.[Order] WHERE TenantId = @t AND OrderId = @orderId", new { t = ctx.TenantId, orderId })
                ?? throw new NotFoundException("Order");
        if ((int)o.UserId != uid) throw new DomainException("forbidden", "Not your order.", 403);
        if ((string)o.Status is not ("Delivered" or "Collected" or "Closed")) throw new DomainException("not_delivered", "Returns open once the order is delivered or collected.", 409);
        var policy = await PolicyAsync(c, ctx.TenantId);
        var lines = await c.QueryAsync(@"SELECT ol.OrderLineId, ol.Gtin, p.Name, ol.Qty, ol.UnitPrice, cl.FamilyCode,
                ISNULL((SELECT SUM(x.Qty) FROM returns.CaseLine x JOIN returns.[Case] cs ON cs.CaseId = x.CaseId WHERE x.OrderLineId = ol.OrderLineId AND cs.Outcome <> 'Refused'), 0) AS Returned
            FROM sales.OrderLine ol JOIN catalog.Product p ON p.Gtin = ol.Gtin JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode
            WHERE ol.OrderId = @orderId", new { orderId });
        var days = (int)(clock.UtcNow - (DateTime)o.UpdatedAt).TotalDays;
        var r = Enum.Parse<ReturnReason>(reason, true);
        var effective = r == ReturnReason.Unopened && opened ? ReturnReason.OpenedHygiene : r;
        var decisions = lines.Select(l => new { line = l, decision = ReturnPolicyEngine.Decide(policy, effective, days, HygieneFamilies.Contains((int)l.FamilyCode)) });
        return new { policy, daysSinceDelivery = days, lines = decisions };
    }

    private static async Task<ReturnPolicy> PolicyAsync(System.Data.Common.DbConnection c, int tenantId)
    {
        var p = await c.QuerySingleOrDefaultAsync("SELECT * FROM returns.Policy WHERE TenantId = @tenantId", new { tenantId }) ?? throw new DomainException("returns_off", "Returns are not configured.", 404);
        return new ReturnPolicy((int)p.UnopenedWindowDays, (bool)p.OpenedHygieneReturnable, (bool)p.FaultyReplacementFirst, (bool)p.TransitDamageInstantReplace, (decimal)p.PointsBonusPct);
    }

    public sealed record CaseLineInput(long OrderLineId, int Qty);
    public sealed record CreateCaseInput(long OrderId, string Reason, bool Opened, string Outcome, string Method, CaseLineInput[] Lines);

    public async Task<object> CreateCaseAsync(RequestContext ctx, CreateCaseInput input)
    {
        var uid = ctx.RequireUser();
        var cfg = await config.GetPublishedAsync(ctx.Tenant!);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var now = clock.UtcNow;
        var o = await c.QuerySingleOrDefaultAsync("SELECT OrderId, UserId, Status, UpdatedAt, StoreId, DeliveryType FROM sales.[Order] WITH (UPDLOCK) WHERE TenantId = @t AND OrderId = @id", new { t = ctx.TenantId, id = input.OrderId }, tx)
                ?? throw new NotFoundException("Order");
        if ((int)o.UserId != uid) throw new DomainException("forbidden", "Not your order.", 403);
        if ((string)o.Status is not ("Delivered" or "Collected" or "Closed")) throw new DomainException("not_delivered", "Returns open once the order is delivered or collected.", 409);
        var policy = await PolicyAsync(c, ctx.TenantId);
        var reason = Enum.Parse<ReturnReason>(input.Reason, true);
        var effective = reason == ReturnReason.Unopened && input.Opened ? ReturnReason.OpenedHygiene : reason;
        var outcome = Enum.Parse<ReturnOutcome>(input.Outcome, true);
        var lines = (await c.QueryAsync("SELECT ol.OrderLineId, ol.Gtin, ol.Brand, ol.BrickCode, ol.UnitPrice, ol.Qty, cl.FamilyCode FROM sales.OrderLine ol JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode WHERE ol.OrderId = @id", new { id = input.OrderId }, tx)).ToList();
        var days = (int)(now - (DateTime)o.UpdatedAt).TotalDays;
        decimal refund = 0;
        foreach (var li in input.Lines)
        {
            var l = lines.SingleOrDefault(x => (long)x.OrderLineId == li.OrderLineId) ?? throw new NotFoundException("Order line");
            var d = ReturnPolicyEngine.Decide(policy, effective, days, HygieneFamilies.Contains((int)l.FamilyCode));
            if (!d.Allowed.Contains(outcome)) throw new DomainException("return_not_allowed", d.Explanation, 422);
            refund += (decimal)l.UnitPrice * li.Qty;
        }
        var bonusPoints = outcome == ReturnOutcome.Points ? ReturnPolicyEngine.PointsForRefund(refund, cfg.Pricing.PointValue, policy.PointsBonusPct) : 0;
        var instant = effective == ReturnReason.TransitDamage && policy.TransitDamageInstantReplace;
        var status = outcome == ReturnOutcome.Refused ? "Refused" : instant ? "Approved" : "Approved";
        var caseId = await c.ExecuteScalarAsync<long>(@"INSERT returns.[Case](TenantId, OrderId, UserId, Reason, Outcome, Method, Status, RefundAmount, BonusPoints, DecisionNote, CreatedAt)
            OUTPUT inserted.CaseId VALUES (@t, @o, @uid, @reason, @outcome, @method, @status, @refund, @bonusPoints, @note, @now)",
            new { t = ctx.TenantId, o = input.OrderId, uid, reason = reason.ToString(), outcome = outcome.ToString(), method = outcome == ReturnOutcome.Replacement && instant ? "None" : input.Method,
                  status, refund = outcome == ReturnOutcome.Refund ? refund : 0, bonusPoints, note = instant ? "Instant replacement (transit damage)" : null, now }, tx);
        foreach (var li in input.Lines)
            await c.ExecuteAsync("INSERT returns.CaseLine(TenantId, CaseId, OrderLineId, Qty) VALUES (@t, @caseId, @OrderLineId, @Qty)", new { t = ctx.TenantId, caseId, li.OrderLineId, li.Qty }, tx);

        object? replacement = null;
        switch (outcome)
        {
            case ReturnOutcome.Refund:
                // Refund to the original method (FakePsp refund is immediate in the sandbox).
                var method = await c.ExecuteScalarAsync<string>("SELECT TOP 1 Method FROM sales.Payment WHERE OrderId = @o AND Method <> 'Points' ORDER BY PaymentId", new { o = input.OrderId }, tx) ?? "StoreCredit";
                await c.ExecuteAsync(@"INSERT sales.Payment(TenantId, OrderId, Method, Amount, Currency, Status, PspReference, CreatedAt, UpdatedAt)
                    VALUES (@t, @o, @method, @refund, @cur, 'Refunded', @ref, @now, @now)", new { t = ctx.TenantId, o = input.OrderId, method, refund, cur = ctx.Tenant!.Currency, @ref = $"rf_{caseId}", now }, tx);
                break;
            case ReturnOutcome.Points:
                var acc = await LoyaltyService.EnsureAccountAsync(c, tx, ctx.TenantId, uid, now);
                await c.ExecuteAsync("INSERT loyalty.Ledger(TenantId, AccountId, At, Type, Points, OrderId, Note) VALUES (@t, @acc, @now, 'Refund', @p, @o, @note)",
                    new { t = ctx.TenantId, acc, now, p = bonusPoints, o = input.OrderId, note = $"Return {caseId} refunded as points (+{policy.PointsBonusPct:0.#}% bonus)" }, tx);
                break;
            case ReturnOutcome.Replacement:
                // Replacement order at zero price, fulfilled from the original store.
                var no = $"RPL-{caseId}-{RandomNumberGenerator.GetInt32(100, 999)}";
                var rid = await c.ExecuteScalarAsync<long>(@"INSERT sales.[Order](TenantId, OrderNo, UserId, Status, DeliveryType, StoreId, SlotId, Subtotal, Tax, Total, Currency, IdempotencyKey, PlacedAt, UpdatedAt)
                    OUTPUT inserted.OrderId SELECT TenantId, @no, UserId, 'Paid', CASE WHEN DeliveryType = 'Home' THEN 'ClickCollect' ELSE DeliveryType END, StoreId, NULL, 0, 0, 0, Currency, @no, @now, @now FROM sales.[Order] WHERE OrderId = @o",
                    new { no, now, o = input.OrderId }, tx);
                foreach (var li in input.Lines)
                {
                    var l = lines.Single(x => (long)x.OrderLineId == li.OrderLineId);
                    await c.ExecuteAsync("INSERT sales.OrderLine(TenantId, OrderId, Gtin, Brand, BrickCode, Qty, UnitPrice, LineTotal, TaxRate) VALUES (@t, @rid, @g, @b, @bc, @q, 0, 0, 0)",
                        new { t = ctx.TenantId, rid, g = (string)l.Gtin, b = (string)l.Brand, bc = (int)l.BrickCode, q = li.Qty }, tx);
                    await c.ExecuteAsync("UPDATE tenant.StockLevel SET Reserved = Reserved + @q WHERE TenantId = @t AND StoreId = @s AND Gtin = @g AND OnHand - Reserved >= @q",
                        new { q = li.Qty, t = ctx.TenantId, s = (int)o.StoreId, g = (string)l.Gtin }, tx);
                }
                await c.ExecuteAsync("INSERT fulfil.PickTask(TenantId, OrderId, StoreId, Status, UpdatedAt) VALUES (@t, @rid, @s, 'Open', @now)", new { t = ctx.TenantId, rid, s = (int)o.StoreId, now }, tx);
                replacement = new { orderId = rid, orderNo = no };
                break;
        }
        await Audit.WriteAsync(c, tx, ctx, "return.created", "ReturnCase", caseId, new { input.Reason, input.Outcome, refund, bonusPoints });
        await outbox.EnqueueAsync(c, tx, ctx.TenantId, "ReturnDecided", new { caseId, userId = uid, outcome = outcome.ToString(), refund, bonusPoints });
        await tx.CommitAsync();
        return new { caseId, status, outcome = outcome.ToString(), refund = outcome == ReturnOutcome.Refund ? refund : 0, bonusPoints, replacement, photoRequired = effective == ReturnReason.TransitDamage };
    }

    /// <summary>Photo proof: JPEG or PNG, max 5 MB, metadata (EXIF / text chunks) stripped, per-tenant 50 MB quota.</summary>
    public async Task<object> AddEvidenceAsync(RequestContext ctx, long caseId, byte[] content, string contentType)
    {
        var uid = ctx.RequireUser();
        if (content.Length is 0 or > 5 * 1024 * 1024) throw new DomainException("file_size", "Photos must be between 1 byte and 5 MB.");
        if (files.TenantUsageBytes(ctx.TenantId) + content.Length > 50L * 1024 * 1024) throw new DomainException("quota", "Sandbox quota reached: 50 MB of uploads per tenant.", 429);
        var (clean, type, ext) = ImageSanitizer.Strip(content, contentType);
        await using var c = await db.OpenAsync(ctx);
        var owner = await c.QuerySingleOrDefaultAsync<int?>("SELECT UserId FROM returns.[Case] WHERE TenantId = @t AND CaseId = @caseId", new { t = ctx.TenantId, caseId }) ?? throw new NotFoundException("Return");
        if (owner != uid) throw new DomainException("forbidden", "Not your return.", 403);
        var path = await files.SaveAsync(ctx.TenantId, "returns", ext, clean);
        await using var tx = await c.BeginTransactionAsync();
        var id = await c.ExecuteScalarAsync<long>(@"INSERT returns.Evidence(TenantId, CaseId, FilePath, ContentType, SizeBytes, Sha256, UploadedAt) OUTPUT inserted.EvidenceId
            VALUES (@t, @caseId, @path, @type, @size, @sha, @now)", new { t = ctx.TenantId, caseId, path, type, size = clean.Length, sha = Convert.ToHexString(SHA256.HashData(clean)), now = clock.UtcNow }, tx);
        await Audit.WriteAsync(c, tx, ctx, "return.evidence", "ReturnCase", caseId, new { id, size = clean.Length });
        await tx.CommitAsync();
        return new { evidenceId = id, bytes = clean.Length, metadataStripped = content.Length - clean.Length };
    }

    public async Task<object> CasesAsync(RequestContext ctx, bool mine)
    {
        await using var c = await db.OpenAsync(ctx);
        return await c.QueryAsync(@"SELECT TOP 100 cs.CaseId, cs.OrderId, o.OrderNo, cs.Reason, cs.Outcome, cs.Method, cs.Status, cs.RefundAmount, cs.BonusPoints, cs.DecisionNote, cs.CreatedAt,
                u.DisplayName AS Customer, (SELECT COUNT(*) FROM returns.Evidence e WHERE e.CaseId = cs.CaseId) AS Photos
            FROM returns.[Case] cs JOIN sales.[Order] o ON o.OrderId = cs.OrderId JOIN idn.[User] u ON u.UserId = cs.UserId
            WHERE cs.TenantId = @t AND (@mine = 0 OR cs.UserId = @uid) ORDER BY cs.CreatedAt DESC", new { t = ctx.TenantId, mine, uid = ctx.UserId ?? 0 });
    }

    public async Task<object> PolicyViewAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        return await PolicyAsync(c, ctx.TenantId);
    }
}

/// <summary>Removes metadata from JPEG (APPn except APP0/JFIF, COM) and PNG (tEXt, zTXt, iTXt, eXIf, tIME) files.</summary>
public static class ImageSanitizer
{
    public static (byte[] Clean, string ContentType, string Ext) Strip(byte[] data, string declared)
    {
        if (data.Length > 3 && data[0] == 0xFF && data[1] == 0xD8) return (StripJpeg(data), "image/jpeg", "jpg");
        if (data.Length > 8 && data[0] == 0x89 && data[1] == 0x50 && data[2] == 0x4E && data[3] == 0x47) return (StripPng(data), "image/png", "png");
        throw new DomainException("file_type", $"Only JPEG or PNG photos are accepted (got {declared}).");
    }

    private static byte[] StripJpeg(byte[] d)
    {
        using var ms = new MemoryStream();
        ms.Write(d, 0, 2);
        var i = 2;
        while (i + 4 <= d.Length && d[i] == 0xFF)
        {
            var marker = d[i + 1];
            if (marker == 0xDA) { ms.Write(d, i, d.Length - i); return ms.ToArray(); } // start of scan: copy the rest
            var len = (d[i + 2] << 8) | d[i + 3];
            if (len < 2 || i + 2 + len > d.Length) throw new DomainException("file_corrupt", "The JPEG file is damaged.");
            var drop = (marker >= 0xE1 && marker <= 0xEF) || marker == 0xFE;
            if (!drop) ms.Write(d, i, 2 + len);
            i += 2 + len;
        }
        throw new DomainException("file_corrupt", "The JPEG file is damaged.");
    }

    private static byte[] StripPng(byte[] d)
    {
        string[] dropped = ["tEXt", "zTXt", "iTXt", "eXIf", "tIME"];
        using var ms = new MemoryStream();
        ms.Write(d, 0, 8);
        var i = 8;
        while (i + 12 <= d.Length)
        {
            var len = (d[i] << 24) | (d[i + 1] << 16) | (d[i + 2] << 8) | d[i + 3];
            var type = System.Text.Encoding.ASCII.GetString(d, i + 4, 4);
            if (len < 0 || i + 12 + len > d.Length) throw new DomainException("file_corrupt", "The PNG file is damaged.");
            if (!dropped.Contains(type)) ms.Write(d, i, 12 + len);
            i += 12 + len;
            if (type == "IEND") break;
        }
        return ms.ToArray();
    }
}
