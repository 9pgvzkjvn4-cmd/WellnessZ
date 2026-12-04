using System.Text.Json;
using System.Text.Json.Serialization;

namespace MyShop.Domain.Config;

/// <summary>
/// Tenant configuration document (R1 draft → validate → preview → publish → rollback).
/// The six onboarding-wizard questions each write one section: market, segments, partners, pricing (and rewards),
/// delivery (and payments), brand. Unknown members are rejected.
/// </summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record TenantConfig
{
    public required string DisplayName { get; init; }
    public required MarketSection Market { get; init; }
    public required int[] Segments { get; init; }
    public required PartnerSection Partners { get; init; }
    public required PricingSection Pricing { get; init; }
    public required DeliverySection Delivery { get; init; }
    public required string[] Payments { get; init; }
    public required BrandSection Brand { get; init; }
    public required ModuleSwitches Modules { get; init; }

    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = false };

    public static TenantConfig Parse(string json)
    {
        try { return JsonSerializer.Deserialize<TenantConfig>(json, Json) ?? throw new DomainException("config_invalid", "Empty configuration."); }
        catch (JsonException ex) { throw new DomainException("config_invalid", $"Configuration is not valid: {ex.Message}"); }
    }

    public string ToJson() => JsonSerializer.Serialize(this, Json);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record MarketSection(string Country, string Currency, string[] Languages, string DefaultLanguage, string TimeZone);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PartnerSection(bool Marketplace, bool Sourcing, bool Riders, bool BeautyAdvisors);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record PricingSection(decimal ReferencePriceMultiplier, decimal TaxRate, decimal PointsPerCurrencyUnit, decimal PointValue, string LoyaltyName);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record DeliverySection(bool Home, bool ClickCollect, bool Lockers, int SlotCapacity, decimal HomeFee, decimal FreeAbove);

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record BrandSection(string PrimaryColour, string? LogoPath, string Tagline);

/// <summary>Mirrors TenantSettings.Modules from R1: every module shown in the film is a switch.</summary>
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ModuleSwitches(bool Loyalty, bool Pulse, bool Sourcing, bool Marketplace, bool GroupBuy, bool RetailMedia, bool Returns, bool Reviews);

public static class TenantConfigValidator
{
    public static readonly string[] KnownLanguages = ["en", "fr", "de", "ar", "hi"];
    public static readonly string[] KnownPayments = ["Card", "Wallet", "BNPL", "COD", "Points", "StoreCredit", "BankTransfer", "Instant", "PayAtPickup"];

    public static IReadOnlyList<string> Validate(TenantConfig c)
    {
        var e = new List<string>();
        if (string.IsNullOrWhiteSpace(c.DisplayName) || c.DisplayName.Length > 80) e.Add("displayName: 1-80 characters.");
        if (c.Market.Country.Length != 2) e.Add("market.country: ISO 3166 alpha-2.");
        if (c.Market.Currency.Length != 3) e.Add("market.currency: ISO 4217.");
        if (c.Market.Languages.Length == 0 || c.Market.Languages.Any(l => !KnownLanguages.Contains(l))) e.Add($"market.languages: choose from {string.Join(", ", KnownLanguages)}.");
        if (!c.Market.Languages.Contains(c.Market.DefaultLanguage)) e.Add("market.defaultLanguage must be one of the languages.");
        if (c.Segments.Length == 0) e.Add("segments: pick at least one catalogue segment.");
        if (c.Pricing.ReferencePriceMultiplier is < 0.5m or > 1.5m) e.Add("pricing.referencePriceMultiplier: 0.5 to 1.5.");
        if (c.Pricing.TaxRate is < 0 or > 0.3m) e.Add("pricing.taxRate: 0 to 0.30.");
        if (c.Pricing.PointValue is <= 0 or > 1) e.Add("pricing.pointValue: greater than 0, at most 1.");
        if (!c.Delivery.Home && !c.Delivery.ClickCollect && !c.Delivery.Lockers) e.Add("delivery: enable at least one delivery option.");
        if (c.Delivery.SlotCapacity is < 1 or > 200) e.Add("delivery.slotCapacity: 1 to 200.");
        if (c.Payments.Length == 0 || c.Payments.Any(p => !KnownPayments.Contains(p))) e.Add($"payments: choose from {string.Join(", ", KnownPayments)}.");
        if (!System.Text.RegularExpressions.Regex.IsMatch(c.Brand.PrimaryColour, "^#[0-9A-Fa-f]{6}$")) e.Add("brand.primaryColour: #RRGGBB.");
        if (c.Modules.Sourcing && !c.Partners.Sourcing) e.Add("modules.sourcing requires partners.sourcing.");
        if (c.Modules.Marketplace && !c.Partners.Marketplace) e.Add("modules.marketplace requires partners.marketplace.");
        if (c.Payments.Contains("Points") && !c.Modules.Loyalty) e.Add("payments: Points requires the loyalty module.");
        return e;
    }

    public static void EnsureValid(TenantConfig c)
    {
        var errors = Validate(c);
        if (errors.Count > 0) throw new DomainException("config_invalid", string.Join(" ", errors));
    }
}
