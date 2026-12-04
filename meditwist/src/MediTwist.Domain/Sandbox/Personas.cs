using MediTwist.Domain.Tenancy;

namespace MediTwist.Domain.Sandbox;

public sealed record Persona(string Code, string DisplayName, string ShownAs, IReadOnlyList<string> Roles, string UsedToShow);

/// <summary>
/// The nine personas in every workspace (section E7). All names are invented. Each persona is a
/// different user (sbx:{workspace}:{persona}) so the two-person rule behaves as with real staff.
/// </summary>
public static class Personas
{
    public const string PlatformCode = "platform";

    public static readonly IReadOnlyList<Persona> All =
    [
        new("superadmin", "Sam Rivera", "Superadmin", [Roles.OrgSuperAdmin, Roles.SiteSuperAdmin], "Setup, configuration, insights, audit"),
        new("lead", "Dr Lee Okafor", "Department lead", [Roles.DepartmentLead, Roles.Clinician], "Pathway builder, offline pack"),
        new("approver1", "Dr Asha Menon", "Approver", [Roles.ClinicalApprover, Roles.Clinician], "First approval"),
        new("approver2", "Dr Tom Haddad", "Approver", [Roles.ClinicalApprover, Roles.Clinician], "Second approval"),
        new("approver3", "Dr Mei Castillo", "Senior approver", [Roles.ClinicalApprover, Roles.Clinician], "Extra approval for a looser change"),
        new("doctor", "Dr Noor Petrov", "Doctor", [Roles.Clinician], "Search, pathway view"),
        new("nurse", "Jo Mensah", "Nurse", [Roles.Nurse], "Nurse view"),
        new("pharmacist", "Ravi Lindqvist", "Pharmacist", [Roles.Pharmacist], "Pharmacist view"),
        new("patient", "Alex", "Patient", [Roles.Patient], "Plain-language view, listen")
    ];

    public static Persona? Find(string? code) => All.FirstOrDefault(p => p.Code == code);

    public static string UserId(string workspaceCode, string personaCode) => $"sbx:{workspaceCode}:{personaCode}";
}
