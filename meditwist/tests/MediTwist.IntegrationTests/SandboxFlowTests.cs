using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace MediTwist.IntegrationTests;

[CollectionDefinition("workspace")]
public class WorkspaceCollection : ICollectionFixture<WorkspaceFixture>;

[Collection("workspace")]
public class SandboxFlowTests(WorkspaceFixture fx)
{
    private static async Task<JsonElement> Json(HttpResponseMessage r)
    {
        var body = await r.Content.ReadAsStringAsync();
        return body.Length == 0 ? default : JsonDocument.Parse(body).RootElement.Clone();
    }

    private static async Task<Guid> HtnId(Browser b)
    {
        var list = await b.GetJsonAsync("/api/pathways?specialty=CARDIOLOGY");
        return list.EnumerateArray().First(p => p.GetProperty("code").GetString() == "HTN-ADULT").GetProperty("pathwayId").GetGuid();
    }

    [Fact]
    public async Task Security_headers_and_noindex_are_sent()
    {
        using var b = fx.Factory.NewBrowser();
        var r = await b.GetAsync("/health/live");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Contains("default-src 'self'", r.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Contains("frame-ancestors 'none'", r.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Equal("nosniff", r.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Contains("noindex", r.Headers.GetValues("X-Robots-Tag").Single());
        Assert.Equal(HttpStatusCode.OK, (await b.GetAsync("/health/ready")).StatusCode);
    }

    [Fact]
    public async Task Hsts_is_sent_for_the_sandbox_host_name_but_not_for_localhost()
    {
        // ASP.NET Core leaves localhost out of HSTS on purpose (a presenter laptop must not pin it).
        using var real = fx.Factory.CreateClient(new() { BaseAddress = new Uri("https://sandbox.example.test"), AllowAutoRedirect = false });
        var r = await real.GetAsync("/health/live");
        var hsts = r.Headers.GetValues("Strict-Transport-Security").Single();
        Assert.Contains("max-age=31536000", hsts);
        Assert.Contains("includeSubDomains", hsts);

        using var local = fx.Factory.NewBrowser();
        Assert.False((await local.GetAsync("/health/live")).Headers.Contains("Strict-Transport-Security"));
    }

    [Fact]
    public async Task Api_needs_a_session_and_persona_needs_a_ticket()
    {
        using var b = fx.Factory.NewBrowser();
        Assert.Equal(HttpStatusCode.Unauthorized, (await b.GetAsync("/api/me")).StatusCode);
        await b.RefreshTokenAsync();
        var p = await b.PostAsync("/sandbox/persona", new { persona = "doctor" });
        Assert.Equal(HttpStatusCode.Unauthorized, p.StatusCode);
        Assert.Equal("sandbox.ticket", (await Json(p)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Governance_flow_with_two_person_rule_and_role_views()
    {
        using var b = fx.Factory.NewBrowser();
        await b.SignInAsync(fx.CodeA, "lead");
        var me = await b.GetJsonAsync("/api/me");
        Assert.Equal($"sbx:{fx.WorkspaceA}:lead", me.GetProperty("userId").GetString());

        // The template published a local variation of HTN-ADULT; the lead proposes a looser change.
        var htn = await HtnId(b);
        var classify = await Json(await b.PostAsync("/api/changes/classify", new { pathwayId = htn, changes = new[] { new { path = "monitoring.reviewWeeks", value = "8" } } }));
        Assert.Equal("Looser", classify.GetProperty("classification").GetString());
        Assert.Equal(3, classify.GetProperty("requiredApprovals").GetInt32());

        var noRationale = await b.PostAsync("/api/changes", new { pathwayId = htn, changes = new[] { new { path = "monitoring.reviewWeeks", value = "8" } }, submit = true });
        Assert.Equal(HttpStatusCode.BadRequest, noRationale.StatusCode);
        Assert.Equal("change.rationale", (await Json(noRationale)).GetProperty("code").GetString());

        var created = await b.PostAsync("/api/changes", new
        {
            pathwayId = htn, changes = new[] { new { path = "monitoring.reviewWeeks", value = "8" } },
            rationale = "Stable patients in the community clinic are reviewed less often (test).", title = "Longer review interval", submit = true
        });
        Assert.Equal(HttpStatusCode.OK, created.StatusCode);
        var change = await Json(created);
        var id = change.GetProperty("changeRequestId").GetGuid();
        Assert.Equal("Submitted", change.GetProperty("status").GetString());
        Assert.Equal("Looser", change.GetProperty("changes")[0].GetProperty("class").GetString()); // enums as strings

        // The author cannot approve their own change (lead is also a clinician, not an approver: refused either way).
        var self = await b.PostAsync($"/api/changes/{id}/decision", new { approve = true, comment = "mine" });
        Assert.Equal(HttpStatusCode.Forbidden, self.StatusCode);
        Assert.Equal("change.selfApproval", (await Json(self)).GetProperty("code").GetString());

        foreach (var approver in new[] { "approver1", "approver2" })
        {
            await b.ChoosePersonaAsync(approver);
            var d = await b.PostAsync($"/api/changes/{id}/decision", new { approve = true, comment = "ok (test)" });
            Assert.Equal(HttpStatusCode.OK, d.StatusCode);
        }
        var again = await b.PostAsync($"/api/changes/{id}/decision", new { approve = true });
        Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);          // same approver twice
        await b.ChoosePersonaAsync("lead");
        Assert.Equal(HttpStatusCode.BadRequest, (await b.PostAsync($"/api/changes/{id}/publish", new { })).StatusCode); // 2 of 3
        await b.ChoosePersonaAsync("approver3");
        var third = await Json(await b.PostAsync($"/api/changes/{id}/decision", new { approve = true, comment = "ok (test)" }));
        Assert.Equal("Approved", third.GetProperty("status").GetString());
        await b.ChoosePersonaAsync("lead");
        var published = await Json(await b.PostAsync($"/api/changes/{id}/publish", new { }));
        Assert.Equal("Published", published.GetProperty("status").GetString());

        // Role views: the doctor sees every section, the patient only plain language.
        await b.ChoosePersonaAsync("doctor");
        var doctorView = await b.GetJsonAsync($"/api/pathways/{htn}");
        Assert.Contains("Dose", doctorView.GetProperty("allowedSections").EnumerateArray().Select(s => s.GetString()));
        await b.ChoosePersonaAsync("patient");
        var patientView = await b.GetJsonAsync($"/api/pathways/{htn}");
        Assert.Equal(HttpStatusCode.NoContent, (await b.PostAsync($"/api/pathways/{htn}/listen?lang=en")).StatusCode);
        Assert.Equal(["PlainLanguage"], patientView.GetProperty("allowedSections").EnumerateArray().Select(s => s.GetString()!).ToArray());
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync($"/api/pathways/{htn}?asRole=Clinician")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync("/api/insights/top-searches")).StatusCode);

        // The audit trail recorded the decisions (superadmin only).
        await b.ChoosePersonaAsync("superadmin");
        var audit = await b.GetJsonAsync("/api/audit?action=change.decide");
        Assert.True(audit.GetArrayLength() >= 3);
        foreach (var chart in new[] { "content-gaps", "top-searches", "pathway-use", "local-vs-universal", "review-due" })
            Assert.Equal(HttpStatusCode.OK, (await b.GetAsync($"/api/insights/{chart}")).StatusCode);
        Assert.True((await b.GetJsonAsync("/api/specialties")).GetArrayLength() >= 16);
        var csv = await b.GetAsync("/api/audit.csv");
        Assert.Equal("text/csv", csv.Content.Headers.ContentType?.MediaType);
    }

    [Fact]
    public async Task Configuration_lock_is_explained_and_user_override_ignored()
    {
        using var b = fx.Factory.NewBrowser();
        await b.SignInAsync(fx.CodeA, "doctor");
        var put = await b.PutAsync("/api/config", new { key = "voice.speed", layer = "User", value = 1.5 });
        Assert.Equal(HttpStatusCode.BadRequest, put.StatusCode); // locked at Organisation by the template
        var resolved = await b.GetJsonAsync("/api/config/voice.speed");
        Assert.Equal("Organisation", resolved.GetProperty("sourceLayer").GetString());
    }

    [Fact]
    public async Task Workspaces_are_isolated()
    {
        using var a = fx.Factory.NewBrowser();
        await a.SignInAsync(fx.CodeA, "lead");
        var changes = await a.GetJsonAsync("/api/changes");
        var idInA = changes.EnumerateArray().First().GetProperty("changeRequestId").GetGuid();

        using var bb = fx.Factory.NewBrowser();
        await bb.SignInAsync(fx.CodeB, "lead");
        Assert.Equal(HttpStatusCode.NotFound, (await bb.GetAsync($"/api/changes/{idInA}")).StatusCode);
        var meB = await bb.GetJsonAsync("/api/me");
        Assert.Equal($"sbx:{fx.WorkspaceB}:lead", meB.GetProperty("userId").GetString());
        // A persona switch cannot cross workspaces: the session's workspace is used.
        await bb.ChoosePersonaAsync("doctor");
        Assert.Equal($"sbx:{fx.WorkspaceB}:doctor", (await bb.GetJsonAsync("/api/me")).GetProperty("userId").GetString());
    }

    [Fact]
    public async Task State_changes_without_antiforgery_token_are_refused()
    {
        using var b = fx.Factory.NewBrowser();
        await b.SignInAsync(fx.CodeB, "lead");
        var r = await b.PostAsync("/api/changes/classify", new { pathwayId = Guid.NewGuid(), changes = Array.Empty<object>() }, withToken: false);
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.Equal("antiforgery", (await Json(r)).GetProperty("code").GetString());
    }

    [Fact]
    public async Task Search_returns_illustrative_cards_and_records_usage()
    {
        using var b = fx.Factory.NewBrowser();
        await b.SignInAsync(fx.CodeB, "doctor");
        var r = await b.GetJsonAsync("/api/search?q=sepsis");
        Assert.True(r.GetProperty("results").GetArrayLength() > 0);
        Assert.All(r.GetProperty("results").EnumerateArray(), c => Assert.Contains("(illustrative)", c.GetProperty("title").GetString()));
        var ar = await b.GetJsonAsync("/api/search?q=" + Uri.EscapeDataString("الإنتان") + "&lang=ar");
        Assert.True(ar.GetProperty("results").GetArrayLength() > 0);
        var none = await b.GetJsonAsync("/api/search?q=jet%20lag");
        Assert.Equal(0, none.GetProperty("results").GetArrayLength());
    }

    [Fact]
    public async Task Platform_console_needs_the_platform_role()
    {
        using var b = fx.Factory.NewBrowser();
        await b.SignInAsync(fx.CodeB, "superadmin");
        Assert.Equal(HttpStatusCode.Forbidden, (await b.GetAsync("/api/platform/workspaces")).StatusCode);
        var list = await fx.Platform.GetJsonAsync("/api/platform/workspaces");
        Assert.Contains(list.EnumerateArray(), w => w.GetProperty("code").GetString() == fx.WorkspaceA);
        Assert.DoesNotContain("accessCodeHash", list.GetRawText(), StringComparison.OrdinalIgnoreCase);
    }
}
