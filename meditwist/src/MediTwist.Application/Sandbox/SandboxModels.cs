using System.Text.Json;
using System.Text.Json.Serialization;
using MediTwist.Application.Governance;

namespace MediTwist.Application.Sandbox;

/// <summary>Sandbox settings. Sandbox:Enabled is guarded at startup: only Sandbox and Development may set it.</summary>
public sealed class SandboxOptions
{
    public const string Section = "Sandbox";
    public bool Enabled { get; set; }
    /// <summary>Hash of the vendor-only admin access code: pbkdf2$iterations$salt$hash. From the environment, never Git.</summary>
    public string? AdminAccessCodeHash { get; set; }
    public string TemplatesFolder { get; set; } = "sandbox/templates";
    public string SamplesFolder { get; set; } = "sandbox/samples";
    public string DemoQueriesFile { get; set; } = "content/packs/sandbox/DEMO-QUERIES.md";
    public int TicketMinutes { get; set; } = 10;
    public int SessionHours { get; set; } = 8;
    public int SelfResetsPerHour { get; set; } = 3;
    public string BannerText { get; set; } = "Sandbox · illustrative content · do not enter patient information";
}

public sealed record WorkspaceBranding(string DisplayName, string PrimaryColour, string? LogoText = null);

/// <summary>One entry of sandbox/workspaces.json (no secrets).</summary>
public sealed record WorkspaceSpec(string Code, string ClientName, string Template, string Country, string TimeZone,
    IReadOnlyList<string> Languages, WorkspaceBranding Branding, DateOnly ExpiresOn);

public sealed record WorkspaceManifest(IReadOnlyList<WorkspaceSpec> Workspaces)
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { WriteIndented = true, DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
    public static WorkspaceManifest Parse(string json) => JsonSerializer.Deserialize<WorkspaceManifest>(json, Json) ?? new([]);
}

public sealed record TemplateSite(string Code, string Name);
public sealed record TemplateGovernance(int RequiredApprovals, int ReviewCycleMonths);
public sealed record TemplateConfig(string Layer, string Key, JsonElement Value, bool IsLocked = false, string? Specialty = null);
public sealed record TemplateScenario(string? LocalVariationOf, IReadOnlyList<FieldValue>? LocalChanges, string? LocalRationale,
    string? PendingChangeOn, IReadOnlyList<FieldValue>? PendingChanges, int SampleUsageDays = 30);

/// <summary>A workspace template in sandbox/templates (section E6).</summary>
public sealed record WorkspaceTemplate
{
    public required string Code { get; init; }
    public string Tier { get; init; } = "Standard";
    public TemplateSite Site { get; init; } = new("MAIN", "Main campus");
    public IReadOnlyList<string> Specialties { get; init; } = [];
    /// <summary>Pack codes, optionally with a version: "CARDIOLOGY@1.0.0". Without a version the lowest catalogued version is installed.</summary>
    public IReadOnlyList<string> Packs { get; init; } = [];
    public TemplateGovernance Governance { get; init; } = new(2, 12);
    /// <summary>"publish" for a live workspace, "stop-at-identity" for fresh-setup.</summary>
    public string Wizard { get; init; } = "publish";
    public IReadOnlyList<TemplateConfig> Config { get; init; } = [];
    public string? FormularySample { get; init; }
    public TemplateScenario? Scenario { get; init; }
}

public sealed record WorkspaceView
{
    public string Code { get; init; } = "";
    public string ClientName { get; init; } = "";
    public string TemplateCode { get; init; } = "";
    public Guid TenantId { get; init; }
    public string CountryCode { get; init; } = "";
    public string TimeZone { get; init; } = "";
    public string LanguagesJson { get; init; } = "[]";
    public string DisplayName { get; init; } = "";
    public string PrimaryColour { get; init; } = "";
    public DateTime ExpiresUtc { get; init; }
    public string Status { get; init; } = "";
    public DateTime CreatedUtc { get; init; }
    public DateTime? LastResetUtc { get; init; }
    public DateTime? LastEnteredUtc { get; init; }
    public DateTime? CodeRotatedUtc { get; init; }
    public int FeedbackCount { get; init; }
}

public sealed record WorkspaceSecretRow
{
    public string Code { get; init; } = "";
    public Guid TenantId { get; init; }
    public string DisplayName { get; init; } = "";
    public string PrimaryColour { get; init; } = "";
    public string ClientName { get; init; } = "";
    public byte[] AccessCodeHash { get; init; } = [];
    public byte[] AccessCodeSalt { get; init; } = [];
    public int AccessCodeIterations { get; init; }
    public DateTime ExpiresUtc { get; init; }
    public string Status { get; init; } = "";
    public int FailedAttempts { get; init; }
    public DateTime? LockedUntilUtc { get; init; }
    public string LanguagesJson { get; init; } = "[]";
}

/// <summary>A newly created or rotated access code. Shown once, never stored or logged.</summary>
public sealed record IssuedCode(string WorkspaceCode, string AccessCode, DateTime ExpiresUtc);

/// <summary>The demo phrases from DEMO-QUERIES.md, by specialty.</summary>
public sealed record DemoQueries(IReadOnlyDictionary<string, IReadOnlyList<string>> MustReturn, IReadOnlyDictionary<string, IReadOnlyList<string>> MustReturnNothing)
{
    public static DemoQueries Parse(string markdown)
    {
        var must = new Dictionary<string, List<string>>();
        var nothing = new Dictionary<string, List<string>>();
        string? section = null; Dictionary<string, List<string>>? target = null;
        foreach (var raw in markdown.Split('\n'))
        {
            var line = raw.Trim();
            if (line.StartsWith("## ")) { section = line[3..].Trim(); target = section is "Hindi" or "Arabic" ? must : null; }
            else if (line.StartsWith("### Must return nothing")) target = nothing;
            else if (line.StartsWith("### Must return")) target = must;
            else if (line.StartsWith("- `") && line.EndsWith('`') && section is not null && target is not null)
            {
                if (!target.TryGetValue(section, out var list)) target[section] = list = [];
                list.Add(line[3..^1]);
            }
        }
        return new DemoQueries(must.ToDictionary(k => k.Key, k => (IReadOnlyList<string>)k.Value), nothing.ToDictionary(k => k.Key, k => (IReadOnlyList<string>)k.Value));
    }
}
