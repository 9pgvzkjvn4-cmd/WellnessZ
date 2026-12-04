namespace MyShop.Application.Modules;

public sealed record Persona(string Code, string Name, string Group, string Role, string App, string? Note = null)
{
    public bool IsPlatform => Group == "Platform";
    public bool IsShopper => Group == "Shopper";
}

/// <summary>Appendix C: 19 personas mapped to 14 roles (+ anonymous guest) and four apps.</summary>
public static class Personas
{
    public static readonly IReadOnlyList<Persona> All =
    [
        new("everyday", "Everyday buyer", "Shopper", "shopper", "store"),
        new("loyal", "Loyal member", "Shopper", "shopper", "store", "Gold tier"),
        new("parent", "Parent or caregiver", "Shopper", "shopper", "store", "Family profile"),
        new("guest", "Guest", "Shopper", "anonymous", "store", "Not signed in"),
        new("reviewer", "Community reviewer", "Shopper", "shopper", "store", "Reviewer badge"),
        new("owner", "Owner", "Tenant team", "tenant.owner", "admin"),
        new("superadmin", "Super admin", "Tenant team", "tenant.admin", "admin"),
        new("category", "Category manager", "Tenant team", "tenant.category", "admin"),
        new("store", "Store and pickup staff", "Tenant team", "tenant.store", "admin", "Tablet view"),
        new("warehouse", "Warehouse staff", "Tenant team", "tenant.warehouse", "admin", "Tablet view"),
        new("care", "Customer care", "Tenant team", "tenant.care", "admin"),
        new("finance", "Finance", "Tenant team", "tenant.finance", "admin"),
        new("supplier", "Supplier", "Partner", "partner.supplier", "partner"),
        new("brand", "Brand advertiser", "Partner", "partner.brand", "partner"),
        new("rider", "Delivery rider", "Partner", "partner.rider", "partner", "Mobile"),
        new("advisor", "In-store beauty advisor", "Partner", "partner.advisor", "partner"),
        new("operator", "Platform operator", "Platform", "platform.superadmin", "platform"),
        new("trust", "Trust and compliance officer", "Platform", "platform.trust", "platform"),
        new("analyst", "Data analyst", "Platform", "platform.analyst", "platform"),
    ];

    public static Persona Get(string code) => All.FirstOrDefault(p => p.Code == code) ?? throw new Domain.NotFoundException($"Persona '{code}'");
}

/// <summary>Who a successful sign-in, invite exchange or persona switch becomes. The API turns it into a token.</summary>
public sealed record AuthPrincipal(int? UserId, int? TenantId, string? TenantCode, string Persona, string DisplayName, string[] Roles, string[] Amr,
    int? PartnerId = null, string? PersonaSwitch = null, DateTimeOffset? StepUpAt = null, TimeSpan? Lifetime = null);
