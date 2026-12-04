using System.Security.Claims;
using MediTwist.Api.Security;
using MediTwist.Application.Abstractions;
using MediTwist.Application.Sandbox;
using MediTwist.Domain.Sandbox;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace MediTwist.Api.Endpoints;

public sealed record EnterRequest(string Code, bool NoticeAccepted);
public sealed record PersonaRequest(string Persona);

public static class SandboxEndpoints
{
    public const string EnterPolicy = "sandbox-enter";

    public static void MapSandbox(this WebApplication app)
    {
        var g = app.MapGroup("/sandbox");

        g.MapPost("/enter", async (EnterRequest r, HttpContext http, SandboxAccessService access, SandboxTicket ticket, IOptions<SandboxOptions> opt) =>
        {
            if (!r.NoticeAccepted)
                return Results.Json(new ApiError("Please confirm you have read the sandbox notice.", "sandbox.notice", 400, http.TraceIdentifier), statusCode: 400);
            var result = await access.EnterAsync(r.Code, http.Connection.RemoteIpAddress?.ToString());
            await access.AuditEnterAsync(result.WorkspaceCode);
            ticket.Issue(http.Response, result.WorkspaceCode, TimeSpan.FromMinutes(opt.Value.TicketMinutes));
            return Results.Ok(result);
        }).RequireRateLimiting(EnterPolicy).AllowAnonymous();

        g.MapPost("/persona", async (PersonaRequest r, HttpContext http, SandboxAccessService access, SandboxTicket ticket, IOptions<SandboxOptions> opt,
            IAntiforgery antiforgery, IMemoryCache cache) =>
        {
            // A fresh ticket, or (to switch persona) the workspace of the current session.
            var ws = ticket.Read(http.Request) ?? http.User.FindFirst(MtClaims.Workspace)?.Value;
            if (ws is null)
                return Results.Json(new ApiError("Enter the access code first.", "sandbox.ticket", 401, http.TraceIdentifier), statusCode: 401);
            var id = await access.ChoosePersonaAsync(ws, r.Persona, http.Connection.RemoteIpAddress?.ToString());
            var claims = new List<Claim>
            {
                new("sub", id.UserId), new("name", id.DisplayName), new(MtClaims.Workspace, id.WorkspaceCode), new(MtClaims.Persona, id.PersonaCode)
            };
            if (id.TenantId is { } t) claims.Add(new(MtClaims.Tenant, t.ToString()));
            claims.AddRange(id.Roles.Select(role => new Claim(ClaimTypes.Role, role)));
            var principal = new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme, "name", ClaimTypes.Role));
            await http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, principal, new AuthenticationProperties
            {
                IsPersistent = false, ExpiresUtc = DateTimeOffset.UtcNow.AddHours(opt.Value.SessionHours)
            });
            SandboxTicket.Clear(http.Response);
            SessionValidation.Forget(cache, id.WorkspaceCode, id.TenantId);
            http.User = principal;
            var tokens = antiforgery.GetAndStoreTokens(http);
            return Results.Ok(new { id.UserId, id.DisplayName, id.Roles, id.WorkspaceCode, id.PersonaCode, antiforgeryToken = tokens.RequestToken });
        }).AllowAnonymous();

        g.MapPost("/leave", async (HttpContext http) =>
        {
            await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            SandboxTicket.Clear(http.Response);
            return Results.NoContent();
        }).AllowAnonymous();

        g.MapGet("/context", async (ICurrentUser user, SandboxAccessService access) =>
            Results.Ok(await access.ContextAsync(user.WorkspaceCode ?? throw new Domain.Common.ForbiddenException("workspace.none", "Not in a sandbox workspace."), user)))
            .RequireAuthorization();

        g.MapGet("/personas", () => Results.Ok(SandboxAccessService.PersonaList())).AllowAnonymous();

        g.MapGet("/demo-queries", async (IOptions<SandboxOptions> opt) =>
            File.Exists(opt.Value.DemoQueriesFile) ? Results.Ok(DemoQueries.Parse(await File.ReadAllTextAsync(opt.Value.DemoQueriesFile))) : Results.NotFound())
            .RequireAuthorization();

        var api = app.MapGroup("/api/sandbox").RequireAuthorization();
        api.MapPost("/feedback", async (FeedbackRequest r, SandboxWorkspaceService s) => { await s.AddFeedbackAsync(r); return Results.NoContent(); });
        api.MapPost("/reset", async (HttpContext http, SandboxWorkspaceService s, SandboxTicket ticket, IOptions<SandboxOptions> opt) =>
        {
            var ws = await s.SelfResetAsync();
            // The old tenant is suspended, so this session ends; a ticket lets the user pick a persona again without the code.
            await http.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
            ticket.Issue(http.Response, ws.Code, TimeSpan.FromMinutes(opt.Value.TicketMinutes));
            return Results.Ok(new { ws.Code, ws.LastResetUtc, personas = SandboxAccessService.PersonaList() });
        });

        var platform = app.MapGroup("/api/platform").RequireAuthorization();
        platform.MapGet("/workspaces", (SandboxWorkspaceService s) => s.ListAsync());
        platform.MapGet("/workspaces/{code}", (string code, SandboxWorkspaceService s) => s.GetAsync(code));
        platform.MapPost("/workspaces", (CreateWorkspaceRequest r, SandboxWorkspaceService s) => s.CreateAsync(r));
        platform.MapPost("/workspaces/{code}/reset", (string code, SandboxWorkspaceService s) => s.ResetAsync(code));
        platform.MapPost("/workspaces/{code}/rotate", (string code, SandboxWorkspaceService s) => s.RotateAsync(code));
        platform.MapPost("/workspaces/{code}/extend", (string code, ExtendRequest r, SandboxWorkspaceService s) => s.ExtendAsync(code, r));
        platform.MapPost("/workspaces/{code}/disable", (string code, SandboxWorkspaceService s) => s.DisableAsync(code));
        platform.MapGet("/feedback", (string? workspace, SandboxWorkspaceService s) => s.FeedbackAsync(workspace));
    }

    public static async ValueTask OnEnterRejected(Microsoft.AspNetCore.RateLimiting.OnRejectedContext context, CancellationToken ct)
    {
        var http = context.HttpContext;
        try { await http.RequestServices.GetRequiredService<SandboxAccessService>().LogRateLimitedAsync(http.Connection.RemoteIpAddress?.ToString()); }
        catch (Exception e) { http.RequestServices.GetRequiredService<ILogger<SandboxAccessService>>().LogWarning(e, "Could not log a rate-limited entry"); }
        http.Response.StatusCode = 429;
        http.Response.Headers.RetryAfter = "60";
        await http.Response.WriteAsJsonAsync(new ApiError("Too many attempts. Wait a minute and try again.", "sandbox.rateLimited", 429, http.TraceIdentifier), ct);
    }
}
