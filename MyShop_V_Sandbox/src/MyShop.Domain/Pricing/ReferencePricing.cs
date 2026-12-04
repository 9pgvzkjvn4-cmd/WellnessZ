namespace MyShop.Domain.Pricing;

/// <summary>
/// Catalogue reference prices are held in EUR. A tenant's starting shelf price = reference × sandbox FX rate × the
/// tenant's pricing.referencePriceMultiplier, rounded to a shelf-friendly ending. FX rates are fixed sandbox values,
/// not live rates.
/// </summary>
public static class ReferencePricing
{
    public static readonly IReadOnlyDictionary<string, decimal> SandboxFx = new Dictionary<string, decimal>
    {
        ["EUR"] = 1m, ["USD"] = 1.08m, ["AED"] = 3.95m, ["INR"] = 90m, ["GBP"] = 0.85m,
    };

    public static decimal ToLocal(decimal referenceEur, string currency) => Math.Round(referenceEur * (SandboxFx.TryGetValue(currency, out var r) ? r : 1m), 2);

    public static decimal ShelfPrice(decimal referenceEur, string currency, decimal multiplier)
    {
        var fx = SandboxFx.TryGetValue(currency, out var r) ? r : 1m;
        var raw = referenceEur * fx * multiplier;
        if (currency == "INR") return Math.Max(9m, Math.Round(raw / 5m, MidpointRounding.AwayFromZero) * 5m - 1m); // e.g. 449
        var whole = Math.Floor(raw);
        return Math.Max(0.99m, whole + 0.99m - (raw - whole < 0.5m && whole >= 1 ? 1m : 0m)); // e.g. 12.99
    }
}
