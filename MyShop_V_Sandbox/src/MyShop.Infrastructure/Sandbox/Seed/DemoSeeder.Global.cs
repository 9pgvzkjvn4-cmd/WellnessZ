using System.Reflection;
using System.Text.Json;
using Dapper;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Domain.Catalogue;
using MyShop.Domain.Config;
using MyShop.Domain.Identity;

namespace MyShop.Infrastructure.Sandbox.Seed;

/// <summary>
/// Deterministic sandbox seeder (blueprint S2/S3): global reference data once, then each tenant from its SeedValue and
/// AnchorDate. Same seed + same anchor date ⇒ same business data (identity values aside), which the reset tests check.
/// </summary>
public sealed partial class DemoSeeder(IDbFactory db, SandboxOptions options, ILogger<DemoSeeder> log) : IDemoSeeder
{
    public const string ObfAttribution = "Open Beauty Facts (ODbL)";
    private static readonly SemaphoreSlim GlobalLock = new(1, 1);

    public async Task EnsureGlobalAsync(CancellationToken ct = default)
    {
        await GlobalLock.WaitAsync(ct);
        try
        {
            await using var conn = await db.OpenPlatformAsync(ct);
            var c = (SqlConnection)conn;
            await using var tx = (SqlTransaction)await c.BeginTransactionAsync(ct);
            await SeedGpcAsync(c, tx);
            await SeedPartnersAsync(c, tx);
            await SeedTemplatesAsync(c, tx);
            var products = await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM catalog.Product", transaction: tx);
            if (products == 0) await SeedCatalogueAsync(c, tx, ct);
            await SeedMarketRulesAsync(c, tx);
            await SeedPlatformUsersAsync(c, tx);
            await tx.CommitAsync(ct);
        }
        finally { GlobalLock.Release(); }
    }

    private static async Task SeedGpcAsync(SqlConnection c, SqlTransaction tx)
    {
        foreach (var s in SeedReference.Segments)
            await c.ExecuteAsync("IF NOT EXISTS (SELECT 1 FROM catalog.GpcSegment WHERE SegmentCode = @Code) INSERT catalog.GpcSegment(SegmentCode, Title, IsMedicine) VALUES (@Code, @Title, @IsMedicine)",
                new { s.Code, s.Title, s.IsMedicine }, tx);
        foreach (var f in SeedReference.Families)
            await c.ExecuteAsync("IF NOT EXISTS (SELECT 1 FROM catalog.GpcFamily WHERE FamilyCode = @Code) INSERT catalog.GpcFamily(FamilyCode, SegmentCode, Title) VALUES (@Code, @Segment, @Title)",
                new { f.Code, f.Segment, f.Title }, tx);
        foreach (var k in SeedReference.Classes)
            await c.ExecuteAsync("IF NOT EXISTS (SELECT 1 FROM catalog.GpcClass WHERE ClassCode = @Code) INSERT catalog.GpcClass(ClassCode, FamilyCode, Title) VALUES (@Code, @Family, @Title)",
                new { k.Code, k.Family, k.Title }, tx);
        foreach (var b in SeedReference.Bricks)
        {
            var family = SeedReference.Classes.First(x => x.Code == b.Class).Family;
            var segment = SeedReference.Families.First(x => x.Code == family).Segment;
            var isMedicine = SeedReference.Segments.First(x => x.Code == segment).IsMedicine;
            await c.ExecuteAsync(@"IF NOT EXISTS (SELECT 1 FROM catalog.GpcBrick WHERE BrickCode = @Code)
                INSERT catalog.GpcBrick(BrickCode, ClassCode, SegmentCode, IsMedicine, Title, ReorderDays) VALUES (@Code, @Class, @segment, @isMedicine, @Title, @ReorderDays)",
                new { b.Code, b.Class, segment, isMedicine, b.Title, b.ReorderDays }, tx);
        }
        foreach (var (cls, t) in SeedReference.ElementTemplates)
            await c.ExecuteAsync("IF NOT EXISTS (SELECT 1 FROM reviews.ElementTemplate WHERE ClassCode = @cls) INSERT reviews.ElementTemplate(ClassCode, Name, Elements) VALUES (@cls, @Name, @json)",
                new { cls, t.Name, json = JsonSerializer.Serialize(t.Elements) }, tx);
    }

    private static async Task SeedPartnersAsync(SqlConnection c, SqlTransaction tx)
    {
        foreach (var p in SeedReference.Partners)
            await c.ExecuteAsync("IF NOT EXISTS (SELECT 1 FROM sourcing.Partner WHERE Code = @Code) INSERT sourcing.Partner(Code, Name, Type, Country, QualityScore, Approved) VALUES (@Code, @Name, @Type, @Country, @Quality, 1)",
                new { p.Code, p.Name, p.Type, p.Country, p.Quality }, tx);
    }

    internal static TenantConfig ConfigFor(SeedReference.TemplateDef t, string displayName, string colour, string? logo, int[]? families = null)
    {
        var city = SeedReference.Cities[t.Country];
        return new TenantConfig
        {
            DisplayName = displayName,
            Market = new MarketSection(t.Country, t.Currency, t.Languages, t.Languages[0], city.TimeZone),
            Segments = families ?? t.Families,
            Partners = new PartnerSection(true, true, true, t.Families.Contains(91050000) || t.Families.Contains(91010000)),
            Pricing = new PricingSection(t.Multiplier, t.TaxRate, t.PointsPerUnit, t.PointValue, t.LoyaltyName),
            Delivery = new DeliverySection(true, true, t.Lockers, 12, t.HomeFee, t.FreeAbove),
            Payments = t.Payments,
            Brand = new BrandSection(colour, logo, t.Tagline),
            Modules = new ModuleSwitches(true, true, true, true, true, true, true, true),
        };
    }

    private static async Task SeedTemplatesAsync(SqlConnection c, SqlTransaction tx)
    {
        foreach (var t in SeedReference.Templates)
        {
            var json = ConfigFor(t, t.Name, "#0E7C66", null).ToJson();
            await c.ExecuteAsync(@"MERGE config.ConfigTemplate AS d USING (SELECT @Code AS TemplateCode) AS s ON d.TemplateCode = s.TemplateCode
                WHEN MATCHED THEN UPDATE SET Name = @Name, Market = @Country, Currency = @Currency, Languages = @langs, Json = @json
                WHEN NOT MATCHED THEN INSERT (TemplateCode, Name, Market, Currency, Languages, Json) VALUES (@Code, @Name, @Country, @Currency, @langs, @json);",
                new { t.Code, t.Name, t.Country, t.Currency, langs = string.Join(',', t.Languages), json }, tx);
        }
    }

    private sealed record ObfRow(string Gtin, string Name, string Brand, int Brick, string? Size, string? Ingredients, string? Image, string SourceRef);

    internal static IReadOnlyList<string> ObfLines()
    {
        var asm = Assembly.GetExecutingAssembly();
        var name = asm.GetManifestResourceNames().Single(n => n.EndsWith("obf-products.jsonl", StringComparison.Ordinal));
        using var s = asm.GetManifestResourceStream(name)!;
        using var r = new StreamReader(s);
        var lines = new List<string>();
        while (r.ReadLine() is { } l) if (l.Length > 0) lines.Add(l);
        return lines;
    }

    private static readonly JsonSerializerOptions Web = new(JsonSerializerDefaults.Web);

    private async Task SeedCatalogueAsync(SqlConnection c, SqlTransaction tx, CancellationToken ct)
    {
        var rng = new Random(20_261_204);
        var product = new Bulk("catalog.Product", ("Gtin", typeof(string)), ("Name", typeof(string)), ("Brand", typeof(string)), ("BrickCode", typeof(int)), ("IsMedicine", typeof(bool)),
            ("Description", typeof(string)), ("Size", typeof(string)), ("ReferencePrice", typeof(decimal)), ("Source", typeof(string)), ("SourceRef", typeof(string)));
        var attr = new Bulk("catalog.ProductAttribute", ("Gtin", typeof(string)), ("Ingredients", typeof(string)), ("Allergens", typeof(string)), ("AgeMinMonths", typeof(int)),
            ("AgeMaxMonths", typeof(int)), ("Certifications", typeof(string)));
        var image = new Bulk("catalog.ProductImage", ("Gtin", typeof(string)), ("Url", typeof(string)), ("SortOrder", typeof(int)), ("Attribution", typeof(string)));
        var seen = new HashSet<string>();
        var perBrick = new Dictionary<int, int>();
        var bricks = SeedReference.Bricks.Where(b => b.Weight > 0).ToDictionary(b => b.Code);

        foreach (var line in ObfLines())
        {
            var o = JsonSerializer.Deserialize<ObfRow>(line, Web)!;
            if (!Gtin.IsValid(o.Gtin) || !bricks.TryGetValue(o.Brick, out var b) || !seen.Add(o.Gtin)) continue;
            var price = PriceIn(new Random(StableHash(o.Gtin)), b);
            product.Add(o.Gtin, Trim(o.Name, 200), Trim(o.Brand, 120), o.Brick, false, $"{b.Title} from the Open Beauty Facts sandbox extract.", o.Size, price, "OBF", o.SourceRef);
            attr.Add(o.Gtin, o.Ingredients is null ? null : Trim(o.Ingredients, 2000), null, null, null, null);
            if (o.Image is not null) image.Add(o.Gtin, o.Image, 0, ObfAttribution);
            perBrick[o.Brick] = perBrick.GetValueOrDefault(o.Brick) + 1;
        }

        // Synthetic fill to ~3,000 products. GTINs use the GS1 restricted-circulation prefix 29, so they never collide with real items.
        var target = 3000 - seen.Count;
        var totalWeight = bricks.Values.Sum(b => b.Weight);
        var serial = 0L;
        string[] certs = ["Vegan", "Cruelty-free", "Dermatologist tested", "Fragrance-free", "Recyclable pack"];
        foreach (var b in bricks.Values.OrderBy(b => b.Code))
        {
            var want = Math.Max(10, (int)Math.Round((double)target * b.Weight / totalWeight) - perBrick.GetValueOrDefault(b.Code) / 2);
            var combos = (from brand in SeedReference.Brands from noun in b.Nouns from size in b.Sizes select (brand, noun, size)).ToList();
            Shuffle(combos, rng);
            // Solenne (the brand partner) is always present in skin, sun and baby so brand demos have data.
            if (b.Class is 91010100 or 91010300 or 91060100) combos.Insert(0, ("Solenne", b.Nouns[0], b.Sizes[0]));
            foreach (var (brand, noun, size) in combos.Distinct().Take(want))
            {
                var gtin = Gtin.FromBody13("029" + (1_000_000_000L + ++serial * 7).ToString("D10"));
                product.Add(gtin, $"{brand} {noun}", brand, b.Code, false, $"{noun} by {brand}. Synthetic sandbox product.", size, PriceIn(rng, b), "Synthetic", null);
                var baby = b.Class is 91060100 or 91060200;
                attr.Add(gtin, IngredientsFor(b.Class), b.Class == 92010100 ? "Milk, soy (illustrative)" : null, baby ? 0 : null, baby ? 36 : null,
                    rng.NextDouble() < 0.5 ? certs[rng.Next(certs.Length)] : null);
                image.Add(gtin, $"/img/p/{gtin}.svg", 0, null);
            }
        }
        var conn = c;
        await product.WriteAsync(conn, tx, ct);
        await attr.WriteAsync(conn, tx, ct);
        await image.WriteAsync(conn, tx, ct);
        log.LogInformation("Catalogue seeded: {Count} products ({Obf} from Open Beauty Facts)", product.Count, seen.Count);
    }

    /// <summary>FNV-1a: string.GetHashCode is randomised per process, so it cannot drive deterministic seeding.</summary>
    internal static int StableHash(string s)
    {
        unchecked
        {
            var h = (int)2166136261;
            foreach (var ch in s) h = (h ^ ch) * 16777619;
            return h & 0x7fffffff;
        }
    }

    private static string Trim(string s, int max) => s.Length <= max ? s : s[..max];
    private static decimal PriceIn(Random rng, SeedReference.Brick b) => Math.Round(b.MinPrice + (decimal)rng.NextDouble() * (b.MaxPrice - b.MinPrice), 1) + 0.09m;

    private static string IngredientsFor(int cls) => cls switch
    {
        92010100 => "Whey protein concentrate (milk), cocoa, emulsifier (soy lecithin), sweetener (sucralose). Illustrative.",
        91030100 => "Aqua, Hydrated Silica, Sorbitol, Glycerin, Sodium Fluoride, Aroma. Illustrative.",
        91060100 => "Aqua, Glycerin, Coco-Glucoside, Citric Acid. Illustrative.",
        91070100 => "Device / dressing. See pack.",
        _ => "Aqua, Glycerin, Caprylic/Capric Triglyceride, Butyrospermum Parkii Butter, Tocopherol. Illustrative.",
    };

    internal static void Shuffle<T>(IList<T> list, Random rng)
    {
        for (var i = list.Count - 1; i > 0; i--) { var j = rng.Next(i + 1); (list[i], list[j]) = (list[j], list[i]); }
    }

    private static async Task SeedMarketRulesAsync(SqlConnection c, SqlTransaction tx)
    {
        if (await c.ExecuteScalarAsync<int>("SELECT COUNT(*) FROM catalog.MarketRule", transaction: tx) > 0) return;
        var sunscreen = await c.ExecuteScalarAsync<string?>("SELECT TOP 1 Gtin FROM catalog.Product WHERE BrickCode = 91010301 AND Source = 'Synthetic' AND Name LIKE '%Spray%' ORDER BY Gtin", transaction: tx);
        if (sunscreen is not null)
            await c.ExecuteAsync("INSERT catalog.MarketRule(Country, Gtin, Action, Reason, CreatedBy) VALUES ('FR', @g, 'Hide', N'Sandbox example: aerosol format not notified for FR', 'seed')", new { g = sunscreen }, tx);
        await c.ExecuteAsync("INSERT catalog.MarketRule(Country, BrickCode, Action, MinAge, Reason, CreatedBy) VALUES ('AE', 91050201, 'AgeGate', 18, N'Sandbox example: fragrance age gate', 'seed')", transaction: tx);
        await c.ExecuteAsync("INSERT catalog.MarketRule(Country, BrickCode, Action, Reason, CreatedBy) VALUES ('IN', 92010101, 'Hide', N'Sandbox example: protein powder needs a food-safety licence (illustrative)', 'seed')", transaction: tx);
    }

    private async Task SeedPlatformUsersAsync(SqlConnection c, SqlTransaction tx)
    {
        var password = options.PlatformPassword;
        string? hash = string.IsNullOrWhiteSpace(password) ? null : Passwords.Hash(password);
        foreach (var p in Personas.All.Where(p => p.IsPlatform))
        {
            var email = $"{p.Code}@platform.myshop.test";
            var id = await c.QuerySingleOrDefaultAsync<int?>("SELECT UserId FROM idn.[User] WHERE TenantId IS NULL AND PersonaCode = @code", new { code = p.Code }, tx);
            if (id is null)
            {
                id = await c.ExecuteScalarAsync<int>(@"INSERT idn.[User](TenantId, PersonaCode, DisplayName, Email, PasswordHash, IsVerified, IsSynthetic)
                    OUTPUT inserted.UserId VALUES (NULL, @code, @name, @email, @hash, 1, 1)", new { code = p.Code, name = $"{p.Name} (demo)", email, hash }, tx);
                await c.ExecuteAsync("INSERT idn.UserRole(UserId, RoleCode) VALUES (@id, @role)", new { id, role = p.Role }, tx);
            }
            else if (hash is not null)
                await c.ExecuteAsync("UPDATE idn.[User] SET PasswordHash = @hash WHERE UserId = @id", new { hash, id }, tx);
        }
    }
}
