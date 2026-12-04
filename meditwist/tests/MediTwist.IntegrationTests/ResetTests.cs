using System.Diagnostics;
using System.Net;

namespace MediTwist.IntegrationTests;

[Collection("workspace")]
public class ResetTests(WorkspaceFixture fx)
{
    [Fact]
    public async Task Reset_creates_a_new_tenant_ends_old_sessions_and_takes_under_two_minutes()
    {
        using var b = fx.Factory.NewBrowser();
        await b.SignInAsync(fx.CodeB, "doctor");
        var before = (await b.GetJsonAsync("/api/me")).GetProperty("tenant").GetProperty("tenantId").GetGuid();

        var sw = Stopwatch.StartNew();
        var reset = await fx.Platform.PostAsync($"/api/platform/workspaces/{fx.WorkspaceB}/reset");
        sw.Stop();
        Assert.Equal(HttpStatusCode.OK, reset.StatusCode);
        Assert.True(sw.Elapsed < TimeSpan.FromMinutes(2), $"reset took {sw.Elapsed}");

        await Task.Delay(TimeSpan.FromSeconds(21)); // session validation is cached for 20 s
        Assert.Equal(HttpStatusCode.Unauthorized, (await b.GetAsync("/api/me")).StatusCode);

        using var again = fx.Factory.NewBrowser();
        await again.SignInAsync(fx.CodeB, "doctor"); // same code still works after a reset
        var after = (await again.GetJsonAsync("/api/me")).GetProperty("tenant").GetProperty("tenantId").GetGuid();
        Assert.NotEqual(before, after);
    }
}
