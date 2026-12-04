using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.HttpOverrides;
using MyShop.Api.Endpoints;
using MyShop.Api.Security;
using MyShop.Application;
using MyShop.Application.Modules;
using MyShop.Infrastructure;
using MyShop.Infrastructure.Data;
using MyShop.Infrastructure.Workers;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;
var sandbox = cfg.GetSection("Sandbox").Get<SandboxOptions>() ?? new SandboxOptions();

// Guard (blueprint 3.4): the sandbox build refuses to start as Production, and a non-sandbox build never gets sandbox adapters.
if (sandbox.Enabled && builder.Environment.IsProduction())
    throw new InvalidOperationException("Sandbox:Enabled=true cannot run with ASPNETCORE_ENVIRONMENT=Production. Use 'Sandbox'.");

var cs = cfg.GetConnectionString("MyShop") ?? throw new InvalidOperationException("ConnectionStrings:MyShop is required.");
var fullText = cfg.GetValue<bool?>("Search:FullText") ?? await SqlSearchIndex.DetectAsync(cs);
builder.Services.AddMyShop(cfg, fullText, runWorkers: cfg.GetValue("Workers:Enabled", true));
builder.Services.AddScoped<RequestContext>();

var jwt = cfg.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();
builder.Services.AddSingleton(jwt);
builder.Services.AddSingleton<TokenService>();
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme).AddJwtBearer();
builder.Services.AddOptions<JwtBearerOptions>(JwtBearerDefaults.AuthenticationScheme).Configure<TokenService>((o, tokens) =>
{
    o.MapInboundClaims = false;
    o.TokenValidationParameters = tokens.Parameters(TokenService.AudienceApi);
    o.Events = new JwtBearerEvents
    {
        // Tokens travel in HttpOnly cookies scoped to /api/t/{code} (or /api/platform); a Bearer header also works for tests and tools.
        OnMessageReceived = m =>
        {
            if (!string.IsNullOrEmpty(m.Token)) return Task.CompletedTask;
            var path = m.Request.Path.Value ?? "";
            if (path.StartsWith("/api/platform", StringComparison.Ordinal)) m.Token = m.Request.Cookies[TokenService.PlatformCookie];
            else if (path.StartsWith("/api/t/", StringComparison.Ordinal))
                m.Token = m.Request.Cookies[TokenService.TenantCookie(path["/api/t/".Length..].Split('/', 2)[0].ToLowerInvariant())];
            return Task.CompletedTask;
        },
    };
});
builder.Services.AddAuthorization(o =>
{
    // Deny by default: every endpoint needs an authenticated user unless it explicitly allows anonymous access.
    o.FallbackPolicy = new AuthorizationPolicyBuilder().RequireAuthenticatedUser().Build();
});
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(http.Connection.RemoteIpAddress?.ToString() ?? "?",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
    o.AddPolicy("reset", http => RateLimitPartition.GetFixedWindowLimiter(http.Connection.RemoteIpAddress?.ToString() ?? "?",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 6, Window = TimeSpan.FromMinutes(1) }));
});
builder.Services.AddOutputCache();
builder.Services.AddProblemDetails();
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.CamelCase;
    o.SerializerOptions.DictionaryKeyPolicy = System.Text.Json.JsonNamingPolicy.CamelCase; // Dapper rows serialise as dictionaries
});
builder.Services.Configure<Microsoft.AspNetCore.Http.Features.FormOptions>(o => o.MultipartBodyLengthLimit = 6 * 1024 * 1024);
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = 8 * 1024 * 1024);
if (cfg.GetValue("Proxy:TrustForwardedHeaders", false))
    builder.Services.Configure<ForwardedHeadersOptions>(o =>
    {
        o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedHost;
        o.KnownIPNetworks.Clear(); o.KnownProxies.Clear();
    });

var app = builder.Build();
app.Logger.LogInformation("MyShop API starting. Sandbox={Sandbox}, environment={Env}, full-text search={FullText}", sandbox.Enabled, app.Environment.EnvironmentName, fullText);

if (cfg.GetValue("Proxy:TrustForwardedHeaders", false)) app.UseForwardedHeaders();
app.UseMyShopProblems();
app.UseMyShopSecurityHeaders();
if (!app.Environment.IsDevelopment() && cfg.GetValue("Https:Hsts", false)) app.UseHsts();
app.UseMiddleware<PlatformIpAllowList>();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    OnPrepareResponse = f =>
    {
        if (f.File.Name != "index.html") f.Context.Response.Headers.CacheControl = "public, max-age=604800, immutable";
    },
});
app.UseRouting();
app.UseRateLimiter();
app.UseAuthentication();
app.UseMiddleware<CsrfMiddleware>();
app.UseMiddleware<ContextMiddleware>();
app.UseAuthorization();
app.UseOutputCache();

app.MapGet("/health/live", () => Results.Ok(new { status = "live" })).AllowAnonymous();
app.MapGet("/health/ready", async (IDbFactory db) =>
{
    await using var c = await db.OpenGlobalAsync();
    await Dapper.SqlMapper.ExecuteScalarAsync<int>(c, "SELECT 1");
    return Bootstrap.Ready || !cfg.GetValue("Workers:Enabled", true) ? Results.Ok(new { status = "ready" }) : Results.Json(new { status = "seeding" }, statusCode: 503);
}).AllowAnonymous();
app.MapGet("/api/sandbox", () => Results.Ok(new
{
    sandbox = sandbox.Enabled, fullTextSearch = fullText, baseDomain = sandbox.BaseDomain, publicBaseUrl = sandbox.PublicBaseUrl,
    adapters = new { payments = sandbox.Enabled ? "FakePsp (simulated)" : "Production PSP", messages = "Demo Inbox", courier = "Simulator", ai = "Rules-based in sandbox" },
})).AllowAnonymous();
app.MapTenantApi();
app.MapPlatformApi();
app.MapPlaceholderImages();
app.MapFallback("/api/{**rest}", () => Results.Problem(statusCode: 404, title: "not_found")).AllowAnonymous();
app.MapFallbackToFile("index.html").AllowAnonymous();
app.Run();

public partial class Program;
