using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using MediTwist.Domain.Sandbox;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.DependencyInjection;

namespace MediTwist.IntegrationTests;

/// <summary>
/// Runs the real API in the Sandbox environment against the database named by
/// ConnectionStrings__MediTwist (see run-integration-tests.sh). The vendor admin code is generated
/// here, so the test never needs a secret from the environment.
/// </summary>
public sealed class SandboxFactory : WebApplicationFactory<Program>
{
    public string AdminCode { get; } = AccessCode.Generate(Personas.PlatformCode);
    public string Root { get; } = FindRoot();

    public static bool DatabaseConfigured => !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("ConnectionStrings__MediTwist"));

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Sandbox");
        // Each test browser gets its own client address, as separate people would. The production
        // pipeline is unchanged; only this test host adds the filter.
        builder.ConfigureServices(s => s.AddSingleton<IStartupFilter, TestClientAddressFilter>());
        builder.UseSetting("Sandbox:AdminAccessCodeHash", SecretHasher.Hash(AccessCode.Parse(AdminCode)!.Value.Secret, 1000).ToCompact());
        builder.UseSetting("Sandbox:TemplatesFolder", Path.Combine(Root, "sandbox", "templates"));
        builder.UseSetting("Sandbox:SamplesFolder", Path.Combine(Root, "sandbox", "samples"));
        builder.UseSetting("Sandbox:DemoQueriesFile", Path.Combine(Root, "content", "packs", "sandbox", "DEMO-QUERIES.md"));
        builder.UseSetting("Packs:OfflineFolder", Path.Combine(Root, "content", "packs", "signed"));
        builder.UseSetting("DataProtection:KeysFolder", "");
        builder.UseSetting("Insights:UserHashKey", Environment.GetEnvironmentVariable("Insights__UserHashKey") ?? "integration-test-user-hash-key-0123456789");
        builder.UseSetting("Governance:DecisionSigningKey", Environment.GetEnvironmentVariable("Governance__DecisionSigningKey") ?? "integration-test-decision-key-0123456789ab");
    }

    private int clients;

    public Browser NewBrowser()
    {
        var client = CreateClient(new WebApplicationFactoryClientOptions { BaseAddress = new Uri("https://localhost"), HandleCookies = true, AllowAutoRedirect = false });
        client.DefaultRequestHeaders.Add(TestClientAddressFilter.Header, $"10.99.0.{Interlocked.Increment(ref clients)}");
        return new Browser(client);
    }

    private static string FindRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "MediTwist.slnx"))) dir = dir.Parent;
        return dir!.FullName;
    }
}

/// <summary>A cookie-keeping client that adds the antiforgery header like the web app does.</summary>
public sealed class Browser(HttpClient http) : IDisposable
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    public HttpClient Http { get; } = http;
    private string? token;

    public async Task RefreshTokenAsync()
    {
        var r = await Http.GetFromJsonAsync<JsonElement>("/api/antiforgery");
        token = r.GetProperty("token").GetString();
    }

    public async Task<HttpResponseMessage> PostAsync(string url, object? body = null, bool withToken = true)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body ?? new { }) };
        if (withToken && token is not null) req.Headers.Add("X-XSRF-TOKEN", token);
        return await Http.SendAsync(req);
    }

    public async Task<HttpResponseMessage> PutAsync(string url, object body)
    {
        using var req = new HttpRequestMessage(HttpMethod.Put, url) { Content = JsonContent.Create(body) };
        if (token is not null) req.Headers.Add("X-XSRF-TOKEN", token);
        return await Http.SendAsync(req);
    }

    public Task<HttpResponseMessage> GetAsync(string url) => Http.GetAsync(url);

    public async Task<JsonElement> GetJsonAsync(string url)
    {
        var r = await Http.GetAsync(url);
        Assert.True(r.IsSuccessStatusCode, $"GET {url} -> {(int)r.StatusCode} {await r.Content.ReadAsStringAsync()}");
        return await r.Content.ReadFromJsonAsync<JsonElement>(Json);
    }

    /// <summary>Enters with a code and chooses a persona; afterwards the token is the one bound to the new user.</summary>
    public async Task SignInAsync(string code, string persona)
    {
        await RefreshTokenAsync();
        var enter = await PostAsync("/sandbox/enter", new { code, noticeAccepted = true });
        Assert.Equal(HttpStatusCode.OK, enter.StatusCode);
        await ChoosePersonaAsync(persona);
    }

    public async Task ChoosePersonaAsync(string persona)
    {
        var p = await PostAsync("/sandbox/persona", new { persona });
        Assert.True(p.StatusCode == HttpStatusCode.OK, $"persona {persona}: {(int)p.StatusCode} {await p.Content.ReadAsStringAsync()}");
        token = (await p.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("antiforgeryToken").GetString();
    }

    public void Dispose() => Http.Dispose();
}

internal sealed class TestClientAddressFilter : IStartupFilter
{
    public const string Header = "X-Test-Client-Address";

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(async (http, nextMiddleware) =>
        {
            if (http.Request.Headers.TryGetValue(Header, out var v) && IPAddress.TryParse(v.ToString(), out var ip)) http.Connection.RemoteIpAddress = ip;
            await nextMiddleware();
        });
        next(app);
    };
}
