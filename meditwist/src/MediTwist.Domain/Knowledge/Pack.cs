using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;
using MediTwist.Domain.Common;

namespace MediTwist.Domain.Knowledge;

public static class Sections
{
    public const string Dose = "Dose", Administration = "Administration", Monitoring = "Monitoring",
        Interactions = "Interactions", Evidence = "Evidence", PlainLanguage = "PlainLanguage";
    public static readonly string[] All = [Dose, Administration, Monitoring, Interactions, Evidence, PlainLanguage];
}

public sealed record PathwayField
{
    public required string Path { get; init; }
    public required string Label { get; init; }
    public required string Kind { get; init; }       // Evidence, Threshold, Drug, Contact, Text
    public required string Section { get; init; }
    public string? Value { get; init; }
    public string? Unit { get; init; }
    public bool IsLocked { get; init; }
    public string StricterWhen { get; init; } = "NotApplicable"; // Lower, Higher, NotApplicable
    public bool ClinicianSupplied { get; init; }
    public bool IsMachineTranslation { get; init; }
}

public sealed record PathwayTranslation(string LanguageCode, IReadOnlyDictionary<string, string> Fields);

public sealed record PathwayDefinition
{
    public required string Code { get; init; }
    public required string Title { get; init; }
    public string? SpecialtyCode { get; init; }
    public string? SourceReference { get; init; }
    public required IReadOnlyList<PathwayField> Fields { get; init; }

    /// <summary>Machine-drafted translations of the plain-language fields only (clinical fields stay in English).</summary>
    public IReadOnlyList<PathwayTranslation> Translations { get; init; } = [];

    /// <summary>The same definition with only the fields of the given sections.</summary>
    public PathwayDefinition ForSections(IEnumerable<string> sections)
    {
        var set = sections.ToHashSet(StringComparer.Ordinal);
        return this with
        {
            Fields = Fields.Where(f => set.Contains(f.Section)).ToList(),
            Translations = set.Contains(Sections.PlainLanguage) ? Translations : []
        };
    }

    /// <summary>The plain-language fields in the given language, falling back to English.</summary>
    public PathwayDefinition InLanguage(string languageCode)
    {
        var t = Translations.FirstOrDefault(x => x.LanguageCode == languageCode);
        if (t is null) return this;
        return this with
        {
            Fields = Fields.Select(f => f.Section == Sections.PlainLanguage && t.Fields.TryGetValue(f.Path, out var v)
                ? f with { Value = v, IsMachineTranslation = true } : f).ToList()
        };
    }

    public PathwayField? Field(string path) => Fields.FirstOrDefault(f => f.Path == path);

    public static PathwayDefinition FromJson(string json) =>
        JsonSerializer.Deserialize<PathwayDefinition>(json, PackJson.Options)
        ?? throw new RuleViolationException("pathway.json", "The pathway definition is empty.");

    public string ToJson() => JsonSerializer.Serialize(this, PackJson.Options);
}

public sealed record CardTranslation(string LanguageCode, string Title, string Statement, string PlainLanguage);

public sealed record PackCard
{
    public required Guid CardId { get; init; }
    public required string Title { get; init; }
    public required string Statement { get; init; }
    public string PlainLanguage { get; init; } = "";
    public int Grade { get; init; }
    public string Strength { get; init; } = "Conditional";
    public string? SourceCode { get; init; }
    public required string SourceReference { get; init; }
    public string LanguageCode { get; init; } = "en";
    public DateOnly? ReviewDue { get; init; }
    public IReadOnlyList<string> Keywords { get; init; } = [];
    public IReadOnlyList<CardTranslation> Translations { get; init; } = [];
}

public sealed record PackPathway(Guid PathwayId, PathwayDefinition Definition);

public sealed record PackDocument
{
    public required string PackCode { get; init; }
    public required string Version { get; init; }
    public required string SpecialtyCode { get; init; }
    public required string SourceCode { get; init; }
    public string? Title { get; init; }
    public IReadOnlyList<PackCard> Cards { get; init; } = [];
    public IReadOnlyList<PackPathway> Pathways { get; init; } = [];

    public static PackDocument Parse(byte[] utf8) =>
        JsonSerializer.Deserialize<PackDocument>(utf8, PackJson.Options)
        ?? throw new RuleViolationException("pack.json", "The pack file is empty.");
}

public static class PackJson
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        WriteIndented = false
    };
}

/// <summary>Semantic version "1.2.3" as a sortable integer: 10203.</summary>
public static class PackVersion
{
    public static int Sort(string version)
    {
        var parts = version.Split('.');
        if (parts.Length != 3 || !parts.All(p => int.TryParse(p, out var n) && n is >= 0 and < 100))
            throw new RuleViolationException("pack.version", $"Version {version} is not in the form major.minor.patch.");
        return int.Parse(parts[0]) * 10000 + int.Parse(parts[1]) * 100 + int.Parse(parts[2]);
    }
}

/// <summary>
/// A pack may be imported only if its bytes match the catalogue's SHA-256 and the catalogue's
/// ECDSA P-256 signature over those bytes verifies with the publisher's public key.
/// </summary>
public static class PackVerifier
{
    public static string Sha256Hex(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes));

    public static void Verify(byte[] packBytes, string expectedSha256, string signatureBase64, string publisherPublicKeyPem)
    {
        var actual = Sha256Hex(packBytes);
        if (!CryptographicOperations.FixedTimeEquals(
                System.Text.Encoding.ASCII.GetBytes(actual),
                System.Text.Encoding.ASCII.GetBytes(expectedSha256.ToLowerInvariant())))
            throw new RuleViolationException("pack.checksum", "The pack file does not match the catalogue checksum. It was changed after signing.");

        byte[] signature;
        try { signature = Convert.FromBase64String(signatureBase64); }
        catch (FormatException) { throw new RuleViolationException("pack.signature", "The pack signature is not valid base64."); }

        using var ecdsa = ECDsa.Create();
        try { ecdsa.ImportFromPem(publisherPublicKeyPem); }
        catch (ArgumentException) { throw new RuleViolationException("pack.publicKey", "The publisher public key is not a valid PEM key."); }
        if (ecdsa.KeySize != 256)
            throw new RuleViolationException("pack.publicKey", "The publisher key must be ECDSA P-256.");
        if (!ecdsa.VerifyData(packBytes, signature, HashAlgorithmName.SHA256))
            throw new RuleViolationException("pack.signature", "The pack signature does not verify with the publisher key.");
    }

    public static string Sign(byte[] packBytes, string privateKeyPem)
    {
        using var ecdsa = ECDsa.Create();
        ecdsa.ImportFromPem(privateKeyPem);
        return Convert.ToBase64String(ecdsa.SignData(packBytes, HashAlgorithmName.SHA256));
    }
}
