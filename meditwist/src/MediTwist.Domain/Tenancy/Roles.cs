namespace MediTwist.Domain.Tenancy;

/// <summary>Role codes. They match core.Role.</summary>
public static class Roles
{
    public const string PlatformAdmin = "PlatformAdmin";
    public const string OrgSuperAdmin = "OrgSuperAdmin";
    public const string SiteSuperAdmin = "SiteSuperAdmin";
    public const string DepartmentLead = "DepartmentLead";
    public const string ClinicalApprover = "ClinicalApprover";
    public const string Clinician = "Clinician";
    public const string Nurse = "Nurse";
    public const string Pharmacist = "Pharmacist";
    public const string Student = "Student";
    public const string Patient = "Patient";

    public static readonly string[] All =
        [PlatformAdmin, OrgSuperAdmin, SiteSuperAdmin, DepartmentLead, ClinicalApprover, Clinician, Nurse, Pharmacist, Student, Patient];

    public static readonly string[] SuperAdmins = [OrgSuperAdmin, SiteSuperAdmin];

    /// <summary>Roles that see clinical content beyond plain language.</summary>
    public static readonly string[] Clinical =
        [OrgSuperAdmin, SiteSuperAdmin, DepartmentLead, ClinicalApprover, Clinician, Nurse, Pharmacist, Student];

    public static bool IsSuperAdmin(IEnumerable<string> roles) => roles.Any(r => SuperAdmins.Contains(r));
}

public enum TenantStatus { Draft, Live, Suspended }

public static class TenantRules
{
    /// <summary>Draft becomes Live once; Live or Draft may be suspended; nothing leaves Suspended.</summary>
    public static void EnsureTransition(TenantStatus from, TenantStatus to)
    {
        var allowed = (from, to) switch
        {
            (TenantStatus.Draft, TenantStatus.Live) => true,
            (TenantStatus.Draft, TenantStatus.Suspended) => true,
            (TenantStatus.Live, TenantStatus.Suspended) => true,
            _ => false
        };
        if (!allowed) throw new Common.RuleViolationException("tenant.status", $"A tenant cannot move from {from} to {to}.");
    }
}
