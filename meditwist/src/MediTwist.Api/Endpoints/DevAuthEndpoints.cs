using System.Security.Claims;
using MediTwist.Application.Abstractions;
using MediTwist.Domain.Sandbox;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;

namespace MediTwist.Api.Endpoints;

/// <summary>Development-only sign-in as a persona of the dev tenant (seeded by D01). Never mapped outside Development.</summary>
public static class DevAuthEndpoints
{
    public static readonly Guid DevTenant = Guid.Parse("00000000-0000-4000-8000-00000000d001");

    public static void MapDevAuth(this WebApplication app)
    {
        app.MapPost("/dev/signin/{persona}", async (string persona, HttpContext http) =>
        {
            var p = Personas.Find(persona);
            if (p is null) return Results.NotFound();
            var claims = new List<Claim> { new("sub", $"dev:{p.Code}"), new("name", p.DisplayName), new(MtClaims.Tenant, DevTenant.ToString()), new(MtClaims.Persona, p.Code) };
            claims.AddRange(p.Roles.Select(r => new Claim(ClaimTypes.Role, r)));
            await http.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme,
                new ClaimsPrincipal(new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme, "name", ClaimTypes.Role)));
            return Results.NoContent();
        }).AllowAnonymous();
    }
}
