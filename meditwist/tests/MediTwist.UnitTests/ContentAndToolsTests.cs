using System.Security.Cryptography;
using System.Text;
using MediTwist.Domain.Calculators;
using MediTwist.Domain.Common;
using MediTwist.Domain.Formulary;
using MediTwist.Domain.Insights;
using MediTwist.Domain.Knowledge;
using MediTwist.Domain.Tenancy;

namespace MediTwist.UnitTests;

public class ContentAndToolsTests
{
    public static TheoryData<string> Packs()
    {
        var d = new TheoryData<string>();
        foreach (var f in Directory.GetFiles(Path.Combine(Repo.Root, "content", "packs", "sandbox"), "*.json")) d.Add(Path.GetFileName(f));
        return d;
    }

    [Theory]
    [MemberData(nameof(Packs))]
    public void Every_sandbox_pack_passes_the_content_check(string file)
    {
        var pack = PackDocument.Parse(File.ReadAllBytes(Repo.PackFile(file)));
        var issues = ContentCheck.Check(pack, File.ReadAllText(Repo.PackFile("REVIEW-LOG.md")));
        Assert.True(issues.Count == 0, string.Join("\n", issues));
    }

    [Fact]
    public void Content_check_flags_a_numeric_dose()
    {
        var pack = PackDocument.Parse(File.ReadAllBytes(Repo.PackFile("CARDIOLOGY-1.0.0.json")));
        var bad = pack with { Cards = [pack.Cards[0] with { Statement = "Give 5 mg once daily." }] };
        Assert.NotEmpty(ContentCheck.Check(bad, null));
    }

    [Fact]
    public void Signed_packs_verify_and_tampering_is_detected()
    {
        var signed = Path.Combine(Repo.Root, "content", "packs", "signed");
        var catalogue = File.ReadAllLines(Path.Combine(Repo.Root, "database", "sandbox", "SBX_S01_pack_catalogue.sql"));
        var pem = File.ReadAllText(Path.Combine(signed, "publisher-public.pem"));
        var rows = catalogue.Select((l, i) => (l, i)).Where(x => x.l.StartsWith("INSERT @c VALUES")).Select(x => catalogue[x.i + 1].Split(", ")).ToList();
        Assert.Equal(6, rows.Count);
        foreach (var p in rows)
        {
            var bytes = File.ReadAllBytes(Path.Combine(signed, p[1].Trim('N', '\'')));
            PackVerifier.Verify(bytes, p[2].Trim('\''), p[3].Trim('\''), pem);
            var tampered = (byte[])bytes.Clone();
            tampered[^2] ^= 0x01;
            Assert.Throws<RuleViolationException>(() => PackVerifier.Verify(tampered, p[2].Trim('\''), p[3].Trim('\''), pem));
        }
    }

    [Fact]
    public void Signature_from_another_key_is_refused()
    {
        var bytes = Encoding.UTF8.GetBytes("{\"packCode\":\"X\"}");
        using var good = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        using var other = ECDsa.Create(ECCurve.NamedCurves.nistP256);
        var sig = PackVerifier.Sign(bytes, other.ExportPkcs8PrivateKeyPem());
        Assert.Throws<RuleViolationException>(() => PackVerifier.Verify(bytes, PackVerifier.Sha256Hex(bytes), sig, good.ExportSubjectPublicKeyInfoPem()));
    }

    [Theory]
    [InlineData("1.0.0", 10000)]
    [InlineData("1.1.0", 10100)]
    [InlineData("2.3.4", 20304)]
    public void Pack_version_sort(string v, int sort) => Assert.Equal(sort, PackVersion.Sort(v));

    [Fact]
    public void Calculators_match_the_brief_examples()
    {
        Assert.Equal(22.9, Math.Round(Calculators.BodyMassIndex(70, 1.75), 1));
        Assert.Equal(93.3, Math.Round(Calculators.MeanArterialPressure(120, 80), 1));
        Assert.Equal(1.82, Math.Round(Calculators.BodySurfaceAreaMosteller(170, 70), 2));
    }

    [Theory]
    [InlineData(0, 1.75)]
    [InlineData(-70, 1.75)]
    [InlineData(double.NaN, 1.75)]
    [InlineData(70, double.PositiveInfinity)]
    public void Calculators_refuse_impossible_input(double w, double h) =>
        Assert.Throws<RuleViolationException>(() => Calculators.BodyMassIndex(w, h));

    [Fact]
    public void Formulary_csv_parses_and_diffs()
    {
        var current = FormularyCsv.Parse(File.ReadAllBytes(Path.Combine(Repo.Root, "sandbox", "samples", "formulary-sample.csv")));
        Assert.Equal(8, current.Count);
        var proposed = FormularyCsv.Parse(Encoding.UTF8.GetBytes(
            "genericName,brandName,form,restricted\namlodipine,Amlotab (fictional),tablet,yes\nnewdrug,Newbrand (fictional),tablet,no\n"));
        var d = FormularyCsv.Diff(current, proposed);
        Assert.Single(d.Added);
        Assert.Single(d.Changed);
        Assert.Equal(7, d.Removed.Count);
    }

    [Theory]
    [InlineData("genericName,brandName,form,restricted\n=cmd(),x,tablet,no\n")]
    [InlineData("genericName,brandName,form,restricted\na,b,tablet,maybe\n")]
    [InlineData("name,brand\na,b\n")]
    [InlineData("genericName,brandName,form,restricted\na,b,tablet,no\na,b,tablet,no\n")]
    public void Formulary_csv_refuses_bad_input(string csv) =>
        Assert.Throws<RuleViolationException>(() => FormularyCsv.Parse(Encoding.UTF8.GetBytes(csv)));

    [Theory]
    [InlineData("=SUM(A1)", "\"'=SUM(A1)\"")]
    [InlineData("+1", "\"'+1\"")]
    [InlineData("@cmd", "\"'@cmd\"")]
    [InlineData("a,b", "\"a,b\"")]
    [InlineData("say \"hi\"", "\"say \"\"hi\"\"\"")]
    [InlineData("plain", "\"plain\"")]
    public void Csv_cells_are_guarded_against_formula_injection(string input, string expected) =>
        Assert.Equal(expected, CsvCellGuard.Cell(input));

    [Fact]
    public void Patient_never_sees_dose_administration_or_interactions()
    {
        var rules = new Dictionary<string, IReadOnlyList<string>> { [Roles.Patient] = Sections.All, [Roles.Clinician] = Sections.All };
        var sections = RoleViews.AllowedSections([Roles.Patient], rules);
        Assert.DoesNotContain(Sections.Dose, sections);
        Assert.DoesNotContain(Sections.Administration, sections);
        Assert.DoesNotContain(Sections.Interactions, sections);
        Assert.Contains(Sections.Dose, RoleViews.AllowedSections([Roles.Clinician], rules));
    }

    [Fact]
    public void Tenant_status_transitions()
    {
        TenantRules.EnsureTransition(TenantStatus.Draft, TenantStatus.Live);
        Assert.Throws<RuleViolationException>(() => TenantRules.EnsureTransition(TenantStatus.Suspended, TenantStatus.Draft));
    }
}
