using System.Net;
using System.Threading.RateLimiting;
using MediTwist.Api;
using MediTwist.Api.Endpoints;
using MediTwist.Api.Security;
using MediTwist.Application;
using MediTwist.Application.Abstractions;
using MediTwist.Infrastructure;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);
StartupGuard.Check(builder.Configuration, builder.Environment);
var sandbox = builder.Configuration.GetValue<bool>("Sandbox:Enabled");
var devAuth = builder.Configuration.GetValue<bool>("DevAuth:Enabled") && builder.Environment.IsDevelopment();

builder.Services.AddMediTwistInfrastructure().AddMediTwistApplication(builder.Configuration);
builder.Services.AddSingleton<SandboxTicket>();
builder.Services.AddMemoryCache();
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ErrorHandler>();
builder.Services.ConfigureHttpJsonOptions(o =>
{
    o.SerializerOptions.PropertyNameCaseInsensitive = true;
    o.SerializerOptions.Converters.Add(new System.Text.Json.Serialization.JsonStringEnumConverter());
});

var keysFolder = builder.Configuration["DataProtection:KeysFolder"];
var dp = builder.Services.AddDataProtection().SetApplicationName("MediTwist");
if (!string.IsNullOrWhiteSpace(keysFolder)) dp.PersistKeysToFileSystem(new DirectoryInfo(keysFolder));

builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme).AddCookie(o =>
{
    o.Cookie.Name = "__Host-meditwist";
    o.Cookie.HttpOnly = true;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.Path = "/";
    o.ExpireTimeSpan = TimeSpan.FromHours(builder.Configuration.GetValue("Sandbox:SessionHours", 8));
    o.SlidingExpiration = false;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = 401; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = 403; return Task.CompletedTask; };
    o.Events.OnValidatePrincipal = SessionValidation.ValidateAsync;
});
builder.Services.AddAuthorization();
builder.Services.AddAntiforgery(o =>
{
    o.HeaderName = AntiforgeryCheck.HeaderName;
    o.Cookie.Name = AntiforgeryCheck.CookieName;
    o.Cookie.SecurePolicy = CookieSecurePolicy.Always;
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Cookie.Path = "/";
});

builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.AddPolicy(SandboxEndpoints.EnterPolicy, http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.OnRejected = SandboxEndpoints.OnEnterRejected;
});

builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto | ForwardedHeaders.XForwardedHost;
    o.ForwardLimit = 1;
    foreach (var cidr in builder.Configuration.GetSection("ForwardedHeaders:KnownNetworks").Get<string[]>() ?? [])
        o.KnownIPNetworks.Add(System.Net.IPNetwork.Parse(cidr));
});
builder.Services.AddHsts(o => { o.MaxAge = TimeSpan.FromDays(365); o.IncludeSubDomains = true; });
if (sandbox) builder.Services.AddHostedService<ExpiryService>();

var app = builder.Build();

app.UseForwardedHeaders();
app.UseExceptionHandler();
if (!app.Environment.IsDevelopment()) app.UseHsts();
app.UseMediTwistSecurityHeaders(sandbox);
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions { OnPrepareResponse = StaticCache.Apply });
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();
app.UseAntiforgeryForStateChanges();

app.MapGet("/health/live", () => Results.Ok(new { status = "live" })).AllowAnonymous();
app.MapGet("/health/ready", async (IDatabase db) =>
{
    try
    {
        await using var s = await db.ForSandboxAsync();
        await s.Scalar<int>("SELECT 1");
        return Results.Ok(new { status = "ready" });
    }
    catch (Exception) { return Results.Json(new { status = "database unavailable" }, statusCode: 503); }
}).AllowAnonymous();

app.MapGet("/api/antiforgery", (HttpContext http, Microsoft.AspNetCore.Antiforgery.IAntiforgery af) =>
    Results.Ok(new { token = af.GetAndStoreTokens(http).RequestToken, headerName = AntiforgeryCheck.HeaderName })).AllowAnonymous();

if (sandbox) app.MapSandbox();
if (devAuth) app.MapDevAuth();
app.MapMediTwistApi();
app.MapFallback("/api/{**rest}", (HttpContext http) =>
    Results.Json(new ApiError("No such API route.", "route.notFound", 404, http.TraceIdentifier), statusCode: 404));
app.MapFallbackToFile("index.html", new StaticFileOptions { OnPrepareResponse = StaticCache.Apply });

app.Run();

public partial class Program;
