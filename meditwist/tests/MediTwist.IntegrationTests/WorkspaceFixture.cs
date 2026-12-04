using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace MediTwist.IntegrationTests;

/// <summary>Creates two fresh workspaces from the general-hospital template through the vendor console API.</summary>
public sealed class WorkspaceFixture : IAsyncLifetime
{
    public SandboxFactory Factory { get; } = new();
    public string CodeA { get; private set; } = "";
    public string CodeB { get; private set; } = "";
    public string WorkspaceA { get; } = "ita" + DateTime.UtcNow.ToString("MMddHHmmss");
    public string WorkspaceB { get; } = "itb" + DateTime.UtcNow.ToString("MMddHHmmss");
    public Browser Platform { get; private set; } = null!;

    public async Task InitializeAsync()
    {
        Platform = Factory.NewBrowser();
        await Platform.SignInAsync(Factory.AdminCode, "platform");
        CodeA = await CreateAsync(WorkspaceA, "Integration test A");
        CodeB = await CreateAsync(WorkspaceB, "Integration test B");
    }

    private async Task<string> CreateAsync(string code, string name)
    {
        var r = await Platform.PostAsync("/api/platform/workspaces", new
        {
            code, clientName = name + " (automated test)", template = "general-hospital", country = "GB", timeZone = "Europe/London",
            languages = new[] { "en", "ar" }, displayName = name, primaryColour = "#0B6B57", expiresOn = DateTime.UtcNow.AddDays(2).ToString("yyyy-MM-dd")
        });
        Assert.True(r.StatusCode == HttpStatusCode.OK, $"create {code}: {(int)r.StatusCode} {await r.Content.ReadAsStringAsync()}");
        return (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("accessCode").GetString()!;
    }

    public async Task DisposeAsync()
    {
        // Nothing can be deleted; the test workspaces are disabled so they cannot be entered again.
        foreach (var ws in new[] { WorkspaceA, WorkspaceB })
            await Platform.PostAsync($"/api/platform/workspaces/{ws}/disable");
        Platform.Dispose();
        await Factory.DisposeAsync();
    }
}
