using MediTwist.Application.Sandbox;
using MediTwist.Domain.Insights;
using MediTwist.Domain.Sandbox;

namespace MediTwist.UnitTests;

public class SandboxTests
{
    [Fact]
    public void Generated_code_has_workspace_prefix_and_60_bits()
    {
        var code = AccessCode.Generate("harbourview");
        Assert.Matches("^harbourview-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$", code);
        Assert.NotEqual(code, AccessCode.Generate("harbourview"));
    }

    [Fact]
    public void Parse_normalises_case_spaces_and_lookalikes()
    {
        var p = AccessCode.Parse(" Harbourview-abcd efgh-jkmo ");
        Assert.Equal(("harbourview", "ABCDEFGHJKM0"), p);
        Assert.Equal("1", AccessCode.Parse("ws1-IIII-LLLL-1111")!.Value.Secret[..1]);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("no-dash")]
    [InlineData("ws-ABCD-EFGH")]
    [InlineData("WS!-ABCD-EFGH-JKMN")]
    [InlineData("ws-ABCD-EFGH-JKMU")]
    public void Parse_rejects_malformed_codes(string? typed) => Assert.Null(AccessCode.Parse(typed));

    [Fact]
    public void Hash_verifies_only_the_right_secret_and_round_trips()
    {
        var h = SecretHasher.Hash("ABCDEFGHJKMN", iterations: 1000);
        Assert.True(SecretHasher.Verify("ABCDEFGHJKMN", h));
        Assert.False(SecretHasher.Verify("ABCDEFGHJKMP", h));
        var back = HashedSecret.FromCompact(h.ToCompact())!;
        Assert.True(SecretHasher.Verify("ABCDEFGHJKMN", back));
        Assert.Equal(210_000, SecretHasher.DefaultIterations);
    }

    [Fact]
    public void Lockout_after_ten_failures_for_fifteen_minutes()
    {
        var now = new DateTime(2026, 12, 1, 9, 0, 0, DateTimeKind.Utc);
        Assert.Equal((9, null), LockoutPolicy.AfterFailure(8, now));
        var (failures, until) = LockoutPolicy.AfterFailure(9, now);
        Assert.Equal(0, failures);
        Assert.Equal(now.AddMinutes(15), until);
        Assert.True(LockoutPolicy.IsLocked(until, now.AddMinutes(14)));
        Assert.False(LockoutPolicy.IsLocked(until, now.AddMinutes(16)));
    }

    [Fact]
    public void Expired_and_disabled_workspaces_refuse_entry()
    {
        var now = DateTime.UtcNow;
        Assert.Null(WorkspaceRules.EntryRefusal(WorkspaceStatus.Active, now.AddDays(1), now));
        Assert.NotNull(WorkspaceRules.EntryRefusal(WorkspaceStatus.Active, now.AddSeconds(-1), now));
        Assert.NotNull(WorkspaceRules.EntryRefusal(WorkspaceStatus.Disabled, now.AddDays(1), now));
    }

    [Fact]
    public void Personas_are_nine_distinct_users_with_invented_names()
    {
        Assert.Equal(9, Personas.All.Count);
        Assert.Equal(9, Personas.All.Select(p => Personas.UserId("ws", p.Code)).Distinct().Count());
        Assert.Equal(3, Personas.All.Count(p => p.Code.StartsWith("approver")));
    }

    [Fact]
    public void Sample_usage_is_deterministic_per_workspace()
    {
        var dept = new SampleDepartment(Guid.Parse("00000000-0000-4000-8000-000000000001"), "CARDIOLOGY",
            [Guid.Parse("00000000-0000-4000-8000-000000000002")], ["blood pressure"]);
        var a = SampleUsage.Generate("harbourview", new DateOnly(2026, 11, 30), 30, [dept], ["jet lag"]);
        var b = SampleUsage.Generate("harbourview", new DateOnly(2026, 11, 30), 30, [dept], ["jet lag"]);
        var c = SampleUsage.Generate("saffron", new DateOnly(2026, 11, 30), 30, [dept], ["jet lag"]);
        Assert.Equal(a, b);
        Assert.False(a.Count == c.Count && a.SequenceEqual(c), "different workspaces should get different sample data");
        Assert.All(a, e => Assert.InRange(e.OccurredUtc, new DateTime(2026, 10, 31), new DateTime(2026, 12, 1)));
    }

    [Fact]
    public void Templates_and_manifest_parse_and_reference_known_templates()
    {
        var manifest = WorkspaceManifest.Parse(File.ReadAllText(Path.Combine(Repo.Root, "sandbox", "workspaces.json")));
        Assert.Equal(6, manifest.Workspaces.Count);
        foreach (var w in manifest.Workspaces)
        {
            AccessCode.EnsureWorkspaceCode(w.Code);
            Assert.True(File.Exists(Path.Combine(Repo.Root, "sandbox", "templates", w.Template + ".json")), w.Template);
        }
        var json = File.ReadAllText(Path.Combine(Repo.Root, "sandbox", "workspaces.json"));
        Assert.DoesNotMatch("[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}", json); // no access codes in Git
    }

    [Fact]
    public void Demo_queries_parse_with_language_sections()
    {
        var q = DemoQueries.Parse(File.ReadAllText(Repo.PackFile("DEMO-QUERIES.md")));
        Assert.Equal(5, q.MustReturnNothing.Count);
        Assert.True(q.MustReturn.ContainsKey("Hindi"));
        Assert.True(q.MustReturn.ContainsKey("Arabic"));
    }
}
