using System.Security.Claims;
using MediTwist.Domain.Sandbox;
using Microsoft.AspNetCore.Http;

namespace MediTwist.Application.Abstractions;

public static class MtClaims
{
    public const string Tenant = "mt_tenant";
    public const string Workspace = "mt_ws";
    public const string Persona = "mt_persona";
}

/// <summary>
/// Reads the user from the HTTP context, unless code runs under a provisioning identity (workspace
/// provisioning, seeding), in which case that identity is used for authorisation and audit.
/// </summary>
public sealed class CurrentUserAccessor(IHttpContextAccessor http) : ICurrentUser
{
    private static readonly AsyncLocal<ProvisioningIdentity?> Override = new();

    private ClaimsPrincipal? Principal => http.HttpContext?.User;

    public bool IsAuthenticated => Override.Value is not null || Principal?.Identity?.IsAuthenticated == true;
    public string UserId => Override.Value?.UserId ?? Principal?.FindFirstValue("sub") ?? "anonymous";
    public string DisplayName => Override.Value?.DisplayName ?? Principal?.FindFirstValue("name") ?? "Anonymous";
    public Guid? TenantId => Override.Value is { } o ? o.TenantId
        : Guid.TryParse(Principal?.FindFirstValue(MtClaims.Tenant), out var t) ? t : null;
    public IReadOnlyList<string> Roles => Override.Value?.Roles
        ?? Principal?.FindAll(ClaimTypes.Role).Select(c => c.Value).ToList() ?? [];
    public string? PersonaCode => Override.Value?.PersonaCode ?? Principal?.FindFirstValue(MtClaims.Persona);
    public string? WorkspaceCode => Override.Value?.WorkspaceCode ?? Principal?.FindFirstValue(MtClaims.Workspace);
    public bool IsInRole(string role) => Roles.Contains(role);

    /// <summary>Runs the following code as a provisioning identity until disposed.</summary>
    public static IDisposable Impersonate(ProvisioningIdentity identity)
    {
        var previous = Override.Value;
        Override.Value = identity;
        return new Restore(previous);
    }

    private sealed class Restore(ProvisioningIdentity? previous) : IDisposable
    {
        public void Dispose() => Override.Value = previous;
    }
}

public sealed record ProvisioningIdentity(string UserId, string DisplayName, Guid? TenantId, IReadOnlyList<string> Roles, string? WorkspaceCode, string? PersonaCode)
{
    public static ProvisioningIdentity ForPersona(Guid tenantId, string workspaceCode, string personaCode)
    {
        var p = Personas.Find(personaCode) ?? throw new ArgumentException($"Unknown persona {personaCode}");
        return new(Personas.UserId(workspaceCode, p.Code), p.DisplayName, tenantId, p.Roles, workspaceCode, p.Code);
    }
}
