using MediTwist.Domain.Tenancy;

namespace MediTwist.Domain.Knowledge;

/// <summary>
/// Which pathway sections a set of roles may see. The rules come from kb.RoleViewRule; this class
/// adds the safety rule that a patient never receives Dose, Administration or Interactions,
/// whatever else the rules say, unless the same user also holds a clinical role.
/// </summary>
public static class RoleViews
{
    private static readonly string[] NeverForPatients = [Sections.Dose, Sections.Administration, Sections.Interactions];

    public static IReadOnlyList<string> AllowedSections(IEnumerable<string> roles, IReadOnlyDictionary<string, IReadOnlyList<string>> rules)
    {
        var roleList = roles.ToList();
        var sections = roleList
            .SelectMany(r => rules.TryGetValue(r, out var s) ? s : [])
            .Distinct()
            .ToHashSet();
        var patientOnly = roleList.Contains(Roles.Patient) && !roleList.Any(r => Roles.Clinical.Contains(r));
        if (patientOnly) sections.ExceptWith(NeverForPatients);
        return Sections.All.Where(sections.Contains).ToList();
    }

    /// <summary>Only department leads and superadmins may preview another role's view.</summary>
    public static bool MayPreviewAsRole(IEnumerable<string> roles) =>
        roles.Any(r => r is Roles.DepartmentLead or Roles.OrgSuperAdmin or Roles.SiteSuperAdmin);
}
