using System.Text.Json;
using System.Text.Json.Serialization;

namespace MyShop.Domain.Loyalty;

/// <summary>Condition of a rule; every non-null member must match. Unknown JSON members are rejected.</summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record RuleCondition
{
    public string? Brand { get; init; }
    public int[]? Families { get; init; }
    public int[]? Bricks { get; init; }
    public int[]? Stores { get; init; }
    public string? Channel { get; init; }
    public decimal? MinSpend { get; init; }

    public static RuleCondition Parse(string json)
    {
        try { return JsonSerializer.Deserialize<RuleCondition>(json, JsonOpts) ?? new RuleCondition(); }
        catch (JsonException ex) { throw new DomainException("rule_condition_invalid", $"Invalid rule condition: {ex.Message}"); }
    }

    public static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web);
    public bool IsEmpty => Brand is null && Families is null && Bricks is null && Stores is null && Channel is null && MinSpend is null;
}

public sealed record LoyaltyRule(int RuleId, string Name, RuleCondition Condition, decimal EarnRate, decimal Multiplier,
    string FundedBy, string? FundingBrand, DateTime ValidFrom, DateTime ValidTo);

public sealed record Tier(string Code, string Name, int MinPoints, decimal Multiplier);

public sealed record EvalLine(string Gtin, string Brand, int BrickCode, int FamilyCode, decimal LineTotal);

public sealed record EvalOrder(DateTime At, int? StoreId, string Channel, IReadOnlyList<EvalLine> Lines)
{
    public decimal Total => Lines.Sum(l => l.LineTotal);
}

public sealed record LedgerEntry(string Type, int Points, int RuleId, string FundedBy, string? FundingBrand, string Note);

public static class LoyaltyEngine
{
    /// <summary>
    /// Pure function: order + rules + tier → ledger entries. A rule with an empty condition is a base earn rule
    /// (type Earn, multiplied by the tier); any other rule is a bonus (type Bonus). Brand-funded bonuses are not
    /// multiplied by the tier because the brand pays a fixed promise.
    /// </summary>
    public static IReadOnlyList<LedgerEntry> Evaluate(EvalOrder order, IEnumerable<LoyaltyRule> rules, Tier tier)
    {
        var entries = new List<LedgerEntry>();
        foreach (var rule in rules.Where(r => r.ValidFrom <= order.At && order.At < r.ValidTo).OrderBy(r => r.RuleId))
        {
            var c = rule.Condition;
            if (c.Channel is not null && !c.Channel.Equals(order.Channel, StringComparison.OrdinalIgnoreCase)) continue;
            if (c.Stores is not null && (order.StoreId is null || !c.Stores.Contains(order.StoreId.Value))) continue;
            if (c.MinSpend is not null && order.Total < c.MinSpend) continue;
            var eligible = order.Lines.Where(l =>
                (c.Brand is null || c.Brand.Equals(l.Brand, StringComparison.OrdinalIgnoreCase)) &&
                (c.Families is null || c.Families.Contains(l.FamilyCode)) &&
                (c.Bricks is null || c.Bricks.Contains(l.BrickCode))).Sum(l => l.LineTotal);
            if (eligible <= 0) continue;
            var isBase = c.IsEmpty;
            var tierMult = rule.FundedBy == "Brand" ? 1m : tier.Multiplier;
            var points = (int)Math.Floor(eligible * rule.EarnRate * rule.Multiplier * tierMult);
            if (points <= 0) continue;
            entries.Add(new LedgerEntry(isBase ? "Earn" : "Bonus", points, rule.RuleId, rule.FundedBy, rule.FundingBrand,
                isBase ? $"{rule.Name} ({tier.Name} x{tier.Multiplier:0.##})" : rule.Name));
        }
        return entries;
    }

    public static Tier TierFor(int lifetimePoints, IReadOnlyList<Tier> tiers) =>
        tiers.Where(t => lifetimePoints >= t.MinPoints).OrderByDescending(t => t.MinPoints).First();

    /// <summary>Maximum points a shopper may burn on an order: up to 50 % of the subtotal.</summary>
    public static int MaxBurn(int balance, decimal subtotal, decimal pointValue) =>
        pointValue <= 0 ? 0 : Math.Max(0, Math.Min(balance, (int)Math.Floor(subtotal * 0.5m / pointValue)));
}

public sealed record SimulationResult(int Orders, decimal Gmv, int BaselinePoints, int DraftPoints, decimal BaselineCost,
    decimal DraftCost, decimal TenantFundedDraftCost, decimal BrandFundedDraftCost, decimal BaselineRewardRatePct,
    decimal DraftRewardRatePct, decimal ElasticityAssumption, decimal ExpectedLiftGmv, string Assumption);

public static class LoyaltySimulator
{
    /// <summary>Replays orders against the published and the draft rule sets. Lift uses a stated elasticity assumption.</summary>
    public static SimulationResult Simulate(IReadOnlyList<EvalOrder> orders, IReadOnlyList<LoyaltyRule> baseline,
        IReadOnlyList<LoyaltyRule> draft, Tier tier, decimal pointValue, decimal elasticityPctPerPoint = 1.5m)
    {
        int bp = 0, dp = 0; decimal tenantCost = 0, brandCost = 0;
        foreach (var o in orders)
        {
            bp += LoyaltyEngine.Evaluate(o, baseline, tier).Sum(e => e.Points);
            foreach (var e in LoyaltyEngine.Evaluate(o, draft, tier))
            {
                dp += e.Points;
                if (e.FundedBy == "Brand") brandCost += e.Points * pointValue; else tenantCost += e.Points * pointValue;
            }
        }
        var gmv = orders.Sum(o => o.Total);
        var bCost = bp * pointValue; var dCost = dp * pointValue;
        var bRate = gmv == 0 ? 0 : bCost / gmv * 100; var dRate = gmv == 0 ? 0 : dCost / gmv * 100;
        var lift = Math.Round(gmv * elasticityPctPerPoint / 100m * (dRate - bRate), 2);
        return new SimulationResult(orders.Count, gmv, bp, dp, Math.Round(bCost, 2), Math.Round(dCost, 2), Math.Round(tenantCost, 2),
            Math.Round(brandCost, 2), Math.Round(bRate, 3), Math.Round(dRate, 3), elasticityPctPerPoint, lift,
            $"Assumption: each +1 percentage point of reward rate lifts sales by {elasticityPctPerPoint}%. Sandbox estimate, not a forecast.");
    }
}
