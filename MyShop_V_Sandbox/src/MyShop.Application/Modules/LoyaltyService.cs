using System.Data.Common;
using Dapper;
using MyShop.Domain;
using MyShop.Domain.Loyalty;

namespace MyShop.Application.Modules;

/// <summary>S8: loyalty earn/burn, tiers, brand-funded bonuses, expiry, simulator. Rules go through draft → publish.</summary>
public sealed class LoyaltyService(IDbFactory db, IClock clock)
{
    internal static async Task<(int ProgramId, decimal PointValue, int ExpiryMonths, List<Tier> Tiers, List<LoyaltyRule> Rules)> LoadAsync(DbConnection c, DbTransaction? tx, int tenantId, string status)
    {
        var prog = await c.QuerySingleOrDefaultAsync<ProgramRow>("SELECT ProgramId, PointValue, ExpiryMonths FROM loyalty.Program WHERE TenantId = @tenantId", new { tenantId }, tx)
                   ?? throw new DomainException("loyalty_off", "Loyalty is not configured for this shop.", 404);
        var tiers = (await c.QueryAsync<TierRow>("SELECT Code, Name, MinPoints, Multiplier FROM loyalty.Tier WHERE ProgramId = @p ORDER BY MinPoints", new { p = prog.ProgramId }, tx))
            .Select(t => new Tier(t.Code, t.Name, t.MinPoints, t.Multiplier)).ToList();
        var rules = (await c.QueryAsync<RuleRow>("SELECT RuleId, Name, ConditionJson, EarnRate, Multiplier, FundedBy, FundingBrand, ValidFrom, ValidTo FROM loyalty.[Rule] WHERE ProgramId = @p AND Status = @status", new { p = prog.ProgramId, status }, tx))
            .Select(r => new LoyaltyRule(r.RuleId, r.Name, RuleCondition.Parse(r.ConditionJson), r.EarnRate, r.Multiplier, r.FundedBy, r.FundingBrand, r.ValidFrom, r.ValidTo)).ToList();
        return (prog.ProgramId, prog.PointValue, prog.ExpiryMonths, tiers, rules);
    }

    internal static async Task<int> EnsureAccountAsync(DbConnection c, DbTransaction tx, int tenantId, int userId, DateTime now)
    {
        var id = await c.QuerySingleOrDefaultAsync<int?>("SELECT AccountId FROM loyalty.Account WHERE TenantId = @tenantId AND UserId = @userId", new { tenantId, userId }, tx);
        return id ?? await c.ExecuteScalarAsync<int>("INSERT loyalty.Account(TenantId, UserId, TierCode, CreatedAt) OUTPUT inserted.AccountId VALUES (@tenantId, @userId, 'MEMBER', @now)", new { tenantId, userId, now }, tx);
    }

    /// <summary>Called inside the checkout / payment transaction once an order is paid.</summary>
    public async Task<int> EarnForOrderAsync(DbConnection c, DbTransaction tx, int tenantId, long orderId, int userId)
    {
        var now = clock.UtcNow;
        var (_, _, expiry, tiers, rules) = await LoadAsync(c, tx, tenantId, "Published");
        var accountId = await EnsureAccountAsync(c, tx, tenantId, userId, now);
        var tierCode = await c.ExecuteScalarAsync<string>("SELECT TierCode FROM loyalty.Account WHERE AccountId = @accountId", new { accountId }, tx);
        var tier = tiers.FirstOrDefault(t => t.Code == tierCode) ?? tiers[0];
        var o = await c.QuerySingleAsync<OrderRow>("SELECT StoreId, PlacedAt FROM sales.[Order] WHERE OrderId = @orderId", new { orderId }, tx);
        var lines = (await c.QueryAsync<LineRow>(@"SELECT ol.Gtin, ol.Brand, ol.BrickCode, cl.FamilyCode, ol.LineTotal FROM sales.OrderLine ol
            JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode WHERE ol.OrderId = @orderId AND ol.UnitPrice > 0", new { orderId }, tx))
            .Select(l => new EvalLine(l.Gtin, l.Brand, l.BrickCode, l.FamilyCode, l.LineTotal)).ToList();
        if (lines.Count == 0) return 0;
        var entries = LoyaltyEngine.Evaluate(new EvalOrder(o.PlacedAt, o.StoreId, "Online", lines), rules, tier);
        foreach (var e in entries)
            await c.ExecuteAsync(@"INSERT loyalty.Ledger(TenantId, AccountId, At, Type, Points, OrderId, RuleId, FundedBy, FundingBrand, ExpiresAt, Note)
                VALUES (@tenantId, @accountId, @now, @Type, @Points, @orderId, @RuleId, @FundedBy, @FundingBrand, @exp, @Note)",
                new { tenantId, accountId, now, e.Type, e.Points, orderId, e.RuleId, e.FundedBy, e.FundingBrand, exp = now.AddMonths(expiry), e.Note }, tx);
        var points = entries.Sum(e => e.Points);
        await c.ExecuteAsync("UPDATE sales.[Order] SET PointsEarned = @points WHERE OrderId = @orderId", new { points, orderId }, tx);
        var lifetime = await c.ExecuteScalarAsync<int>("SELECT ISNULL(SUM(Points),0) FROM loyalty.Ledger WHERE AccountId = @accountId AND Points > 0", new { accountId }, tx);
        var newTier = LoyaltyEngine.TierFor(lifetime, tiers);
        if (newTier.Code != tierCode)
            await c.ExecuteAsync("UPDATE loyalty.Account SET TierCode = @code WHERE AccountId = @accountId", new { code = newTier.Code, accountId }, tx);
        return points;
    }

    public async Task<object> MyLoyaltyAsync(RequestContext ctx)
    {
        var uid = ctx.RequireUser();
        await using var c = await db.OpenAsync(ctx);
        var (_, pointValue, expiry, tiers, rules) = await LoadAsync(c, null, ctx.TenantId, "Published");
        var bal = await c.QuerySingleOrDefaultAsync("SELECT AccountId, TierCode, Balance, LifetimeEarned FROM loyalty.vBalance WHERE TenantId = @t AND UserId = @uid", new { t = ctx.TenantId, uid });
        var ledger = bal is null ? [] : await c.QueryAsync("SELECT TOP 20 At, Type, Points, FundedBy, FundingBrand, Note, ExpiresAt FROM loyalty.Ledger WHERE AccountId = @a ORDER BY LedgerId DESC", new { a = (int)bal.AccountId });
        int lifetime = bal is null ? 0 : (int)bal.LifetimeEarned;
        var next = tiers.FirstOrDefault(t => t.MinPoints > lifetime);
        return new
        {
            balance = bal is null ? 0 : (int)bal.Balance, tier = bal?.TierCode ?? "MEMBER", lifetime, pointValue,
            value = Math.Round((bal is null ? 0 : (int)bal.Balance) * pointValue, 2), expiryMonths = expiry,
            nextTier = next is null ? null : new { next.Code, next.Name, pointsToGo = next.MinPoints - lifetime },
            tiers, bonuses = rules.Where(r => !r.Condition.IsEmpty).Select(r => new { r.Name, r.FundedBy, r.FundingBrand, r.ValidTo }), ledger,
        };
    }

    public async Task<object> AdminAsync(RequestContext ctx)
    {
        await using var c = await db.OpenAsync(ctx);
        var program = await c.QuerySingleOrDefaultAsync("SELECT * FROM loyalty.Program WHERE TenantId = @t", new { t = ctx.TenantId });
        var tiers = await c.QueryAsync("SELECT * FROM loyalty.Tier WHERE TenantId = @t ORDER BY MinPoints", new { t = ctx.TenantId });
        var rules = await c.QueryAsync("SELECT * FROM loyalty.[Rule] WHERE TenantId = @t AND Status <> 'Retired' ORDER BY Status DESC, RuleId", new { t = ctx.TenantId });
        var stats = await c.QuerySingleAsync(@"SELECT COUNT(DISTINCT AccountId) AS Members,
                ISNULL(SUM(CASE WHEN Points > 0 THEN Points END),0) AS Issued, ISNULL(-SUM(CASE WHEN Type = 'Burn' THEN Points END),0) AS Burned,
                ISNULL(SUM(CASE WHEN FundedBy = 'Brand' THEN Points END),0) AS BrandFunded
            FROM loyalty.Ledger WHERE TenantId = @t", new { t = ctx.TenantId });
        return new { program, tiers, rules, stats };
    }

    public sealed record RuleInput(int? RuleId, string Name, string ConditionJson, decimal EarnRate, decimal Multiplier, string FundedBy, string? FundingBrand, DateTime ValidFrom, DateTime ValidTo);

    /// <summary>Rules are configuration: they are edited as drafts and only take effect when published (step-up).</summary>
    public async Task<object> SaveDraftRuleAsync(RequestContext ctx, RuleInput r)
    {
        RuleCondition.Parse(r.ConditionJson);
        if (r.FundedBy == "Brand" && string.IsNullOrWhiteSpace(r.FundingBrand)) throw new DomainException("brand_required", "Brand-funded rules need a funding brand.");
        if (r.ValidTo <= r.ValidFrom) throw new DomainException("validity", "ValidTo must be after ValidFrom.");
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var programId = await c.ExecuteScalarAsync<int>("SELECT ProgramId FROM loyalty.Program WHERE TenantId = @t", new { t = ctx.TenantId }, tx);
        int id;
        if (r.RuleId is int rid)
        {
            id = rid;
            var n = await c.ExecuteAsync(@"UPDATE loyalty.[Rule] SET Name=@Name, ConditionJson=@ConditionJson, EarnRate=@EarnRate, Multiplier=@Multiplier, FundedBy=@FundedBy, FundingBrand=@FundingBrand, ValidFrom=@ValidFrom, ValidTo=@ValidTo
                WHERE TenantId = @t AND RuleId = @rid AND Status = 'Draft'", new { r.Name, r.ConditionJson, r.EarnRate, r.Multiplier, r.FundedBy, r.FundingBrand, r.ValidFrom, r.ValidTo, t = ctx.TenantId, rid }, tx);
            if (n == 0) throw new DomainException("rule_not_draft", "Only draft rules can be edited; copy a published rule to a new draft.", 409);
        }
        else
            id = await c.ExecuteScalarAsync<int>(@"INSERT loyalty.[Rule](TenantId, ProgramId, Name, ConditionJson, EarnRate, Multiplier, FundedBy, FundingBrand, ValidFrom, ValidTo, Status)
                OUTPUT inserted.RuleId VALUES (@t, @programId, @Name, @ConditionJson, @EarnRate, @Multiplier, @FundedBy, @FundingBrand, @ValidFrom, @ValidTo, 'Draft')",
                new { t = ctx.TenantId, programId, r.Name, r.ConditionJson, r.EarnRate, r.Multiplier, r.FundedBy, r.FundingBrand, r.ValidFrom, r.ValidTo }, tx);
        await Audit.WriteAsync(c, tx, ctx, "loyalty.rule.draft", "Rule", id, r);
        await tx.CommitAsync();
        return new { ruleId = id };
    }

    public async Task<object> PublishDraftRulesAsync(RequestContext ctx)
    {
        TenantAccess.EnsureStepUp(ctx, clock);
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        var n = await c.ExecuteAsync("UPDATE loyalty.[Rule] SET Status = 'Published' WHERE TenantId = @t AND Status = 'Draft'", new { t = ctx.TenantId }, tx);
        await Audit.WriteAsync(c, tx, ctx, "loyalty.rules.published", "Rule", null, new { count = n });
        await tx.CommitAsync();
        return new { published = n };
    }

    public async Task<object> RetireRuleAsync(RequestContext ctx, int ruleId)
    {
        await using var c = await db.OpenAsync(ctx);
        await using var tx = await c.BeginTransactionAsync();
        await c.ExecuteAsync("UPDATE loyalty.[Rule] SET Status = 'Retired' WHERE TenantId = @t AND RuleId = @ruleId", new { t = ctx.TenantId, ruleId }, tx);
        await Audit.WriteAsync(c, tx, ctx, "loyalty.rule.retired", "Rule", ruleId);
        await tx.CommitAsync();
        return new { ok = true };
    }

    /// <summary>Replays the last 90 days of orders against published vs published+draft rules.</summary>
    public async Task<SimulationResult> SimulateAsync(RequestContext ctx, decimal elasticity)
    {
        await using var c = await db.OpenAsync(ctx);
        var (_, pointValue, _, tiers, published) = await LoadAsync(c, null, ctx.TenantId, "Published");
        var (_, _, _, _, drafts) = await LoadAsync(c, null, ctx.TenantId, "Draft");
        var from = clock.UtcNow.AddDays(-90);
        var rows = await c.QueryAsync<SimRow>(@"SELECT o.OrderId, o.PlacedAt, o.StoreId, ol.Gtin, ol.Brand, ol.BrickCode, cl.FamilyCode, ol.LineTotal
            FROM sales.[Order] o JOIN sales.OrderLine ol ON ol.OrderId = o.OrderId
            JOIN catalog.GpcBrick b ON b.BrickCode = ol.BrickCode JOIN catalog.GpcClass cl ON cl.ClassCode = b.ClassCode
            WHERE o.TenantId = @t AND o.PlacedAt >= @from AND o.Status NOT IN ('Cancelled','Refunded') AND ol.UnitPrice > 0", new { t = ctx.TenantId, from });
        // Replay rules as if valid for the whole window (the question is "what if this rule set had applied").
        static LoyaltyRule Always(LoyaltyRule r) => r with { ValidFrom = DateTime.MinValue, ValidTo = DateTime.MaxValue };
        var orders = rows.GroupBy(r => r.OrderId).Select(g => new EvalOrder(g.First().PlacedAt, g.First().StoreId, "Online",
            g.Select(l => new EvalLine(l.Gtin, l.Brand, l.BrickCode, l.FamilyCode, l.LineTotal)).ToList())).ToList();
        var baseline = published.Select(Always).ToList();
        var draft = published.Concat(drafts).Select(Always).ToList();
        return LoyaltySimulator.Simulate(orders, baseline, draft, tiers[0], pointValue, elasticity);
    }

    /// <summary>Expiry job: expires points earned before ExpiresAt that were not yet burned/expired (FIFO approximation).</summary>
    public async Task<int> ExpireAsync(DbConnection platformConn, CancellationToken ct)
    {
        return await platformConn.ExecuteAsync(@"
            INSERT loyalty.Ledger(TenantId, AccountId, At, Type, Points, Note)
            SELECT x.TenantId, x.AccountId, SYSUTCDATETIME(), 'Expire', -x.ToExpire, 'Points expired'
            FROM (SELECT l.TenantId, l.AccountId,
                    SUM(CASE WHEN l.Points > 0 AND l.ExpiresAt < SYSUTCDATETIME() THEN l.Points ELSE 0 END)
                    + SUM(CASE WHEN l.Points < 0 THEN l.Points ELSE 0 END) AS ToExpire
                  FROM loyalty.Ledger l GROUP BY l.TenantId, l.AccountId) x
            WHERE x.ToExpire > 0");
    }

    private sealed class ProgramRow { public int ProgramId { get; set; } public decimal PointValue { get; set; } public int ExpiryMonths { get; set; } }
    private sealed class TierRow { public string Code { get; set; } = ""; public string Name { get; set; } = ""; public int MinPoints { get; set; } public decimal Multiplier { get; set; } }
    private sealed class RuleRow { public int RuleId { get; set; } public string Name { get; set; } = ""; public string ConditionJson { get; set; } = "{}"; public decimal EarnRate { get; set; } public decimal Multiplier { get; set; } public string FundedBy { get; set; } = ""; public string? FundingBrand { get; set; } public DateTime ValidFrom { get; set; } public DateTime ValidTo { get; set; } }
    private sealed class OrderRow { public int StoreId { get; set; } public DateTime PlacedAt { get; set; } }
    private sealed class LineRow { public string Gtin { get; set; } = ""; public string Brand { get; set; } = ""; public int BrickCode { get; set; } public int FamilyCode { get; set; } public decimal LineTotal { get; set; } }
    private sealed class SimRow { public long OrderId { get; set; } public DateTime PlacedAt { get; set; } public int StoreId { get; set; } public string Gtin { get; set; } = ""; public string Brand { get; set; } = ""; public int BrickCode { get; set; } public int FamilyCode { get; set; } public decimal LineTotal { get; set; } }
}
