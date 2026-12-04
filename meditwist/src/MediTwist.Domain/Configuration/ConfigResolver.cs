using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using MediTwist.Domain.Common;

namespace MediTwist.Domain.Configuration;

/// <summary>The seven layers, from the most general to the most specific.</summary>
public enum ConfigLayer : byte
{
    Universal = 1, Country = 2, Organisation = 3, Site = 4, Specialty = 5, Department = 6, User = 7
}

public sealed record ConfigKeyDefinition(string Key, string Description, string ValueType, ConfigLayer MinLayer, ConfigLayer MaxLayer)
{
    public bool AllowsLayer(ConfigLayer layer) =>
        layer == ConfigLayer.Universal || (layer >= MinLayer && layer <= MaxLayer);
}

/// <summary>One stored value at one layer for one scope.</summary>
public sealed record ConfigCandidate(ConfigLayer Layer, string ScopeKey, string ValueJson, bool IsLocked, string ModifiedBy, DateTime? ValidFrom = null);

public sealed record IgnoredOverride(ConfigLayer Layer, string ValueJson, string Reason);

public sealed record ResolvedConfig(
    string Key,
    string ValueJson,
    ConfigLayer SourceLayer,
    bool IsLocked,
    ConfigLayer? LockedAt,
    IReadOnlyList<ConfigCandidate> Stack,
    IReadOnlyList<IgnoredOverride> IgnoredOverrides);

/// <summary>
/// Resolves a key through the seven layers. The most specific value wins unless a more general
/// layer locked the key: then every override below the lock is ignored, with the reason.
/// Values at layers the key does not allow are ignored too.
/// </summary>
public static class ConfigResolver
{
    public static ResolvedConfig Resolve(ConfigKeyDefinition key, IEnumerable<ConfigCandidate> candidates)
    {
        var ordered = candidates.OrderBy(c => c.Layer).ToList();
        if (ordered.Count == 0 || ordered[0].Layer != ConfigLayer.Universal)
            throw new RuleViolationException("config.noDefault", $"Key {key.Key} has no universal default.");

        ConfigCandidate winner = ordered[0];
        ConfigLayer? lockedAt = winner.IsLocked ? winner.Layer : null;
        var ignored = new List<IgnoredOverride>();

        foreach (var c in ordered.Skip(1))
        {
            if (!key.AllowsLayer(c.Layer))
            {
                ignored.Add(new IgnoredOverride(c.Layer, c.ValueJson,
                    $"{key.Key} may only be set from {key.MinLayer} to {key.MaxLayer}."));
                continue;
            }
            if (lockedAt is not null)
            {
                ignored.Add(new IgnoredOverride(c.Layer, c.ValueJson,
                    $"Locked at the {lockedAt} layer; values below a lock are ignored."));
                continue;
            }
            winner = c;
            if (c.IsLocked) lockedAt = c.Layer;
        }

        return new ResolvedConfig(key.Key, winner.ValueJson, winner.Layer, lockedAt is not null, lockedAt, ordered, ignored);
    }

    /// <summary>Checks a write before it is stored: layer allowed, not below a lock, value valid.</summary>
    public static void EnsureWritable(ConfigKeyDefinition key, ConfigLayer layer, string valueJson, IEnumerable<ConfigCandidate> above)
    {
        if (layer == ConfigLayer.Universal || layer == ConfigLayer.Country)
            throw new RuleViolationException("config.sharedLayer", "Universal and Country values are published by the content publisher, not set by a tenant.");
        if (!key.AllowsLayer(layer))
            throw new RuleViolationException("config.layer", $"{key.Key} may only be set from the {key.MinLayer} to the {key.MaxLayer} layer.");
        var lockAbove = above.Where(c => c.Layer < layer && c.IsLocked).OrderBy(c => c.Layer).FirstOrDefault();
        if (lockAbove is not null)
            throw new RuleViolationException("config.locked", $"{key.Key} is locked at the {lockAbove.Layer} layer.");
        ConfigValueValidator.Validate(key, valueJson);
    }
}

public static partial class ConfigValueValidator
{
    private static readonly string[] Languages = ["en", "hi", "ar"];

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")] private static partial Regex Hex();
    [GeneratedRegex(@"^[0-9 +()\-]{3,24}$")] private static partial Regex Phone();

    public static void Validate(ConfigKeyDefinition key, string valueJson)
    {
        JsonElement value;
        try { value = JsonDocument.Parse(valueJson).RootElement.Clone(); }
        catch (JsonException) { throw new RuleViolationException("config.json", "The value is not valid JSON."); }

        switch (key.ValueType)
        {
            case "number":
                if (value.ValueKind != JsonValueKind.Number) Fail(key, "a number");
                if (key.Key == "voice.speed" && (value.GetDouble() < 0.5 || value.GetDouble() > 2.0))
                    throw new RuleViolationException("config.range", "voice.speed must be between 0.5 and 2.0.");
                break;
            case "string":
                if (value.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(value.GetString())) Fail(key, "a text value");
                if (value.GetString()!.Length > 100) Fail(key, "at most 100 characters");
                break;
            case "colour":
                if (value.ValueKind != JsonValueKind.String || !Hex().IsMatch(value.GetString()!)) Fail(key, "a colour like #0B6B57");
                break;
            case "phone":
                if (value.ValueKind != JsonValueKind.String || !Phone().IsMatch(value.GetString()!)) Fail(key, "a phone number (digits, spaces, + ( ) -)");
                break;
            case "language":
                if (value.ValueKind != JsonValueKind.String || !Languages.Contains(value.GetString())) Fail(key, "one of en, hi, ar");
                break;
            case "stringList":
                if (value.ValueKind != JsonValueKind.Array || value.EnumerateArray().Any(e => e.ValueKind != JsonValueKind.String)) Fail(key, "a list of text values");
                if (key.Key == "locale.enabledLanguages" && value.EnumerateArray().Any(e => !Languages.Contains(e.GetString())))
                    Fail(key, "a list of en, hi, ar");
                break;
            default:
                throw new RuleViolationException("config.type", $"Unknown value type {key.ValueType}.");
        }
    }

    private static void Fail(ConfigKeyDefinition key, string expected) =>
        throw new RuleViolationException("config.value", $"{key.Key} must be {expected}.");
}

/// <summary>Brand colours must keep text readable: contrast against white of at least 4.5 to 1.</summary>
public static class ColourContrast
{
    public const string DefaultPrimary = "#0B6B57";

    public static double RatioAgainstWhite(string hex)
    {
        double Channel(int i)
        {
            var c = int.Parse(hex.AsSpan(1 + i * 2, 2), NumberStyles.HexNumber) / 255.0;
            return c <= 0.03928 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
        }
        var luminance = 0.2126 * Channel(0) + 0.7152 * Channel(1) + 0.0722 * Channel(2);
        return 1.05 / (luminance + 0.05);
    }

    /// <summary>Returns the colour if valid and readable, otherwise the default colour.</summary>
    public static string SafePrimary(string? hex) =>
        hex is not null && System.Text.RegularExpressions.Regex.IsMatch(hex, "^#[0-9A-Fa-f]{6}$") && RatioAgainstWhite(hex) >= 4.5
            ? hex.ToUpperInvariant()
            : DefaultPrimary;
}
