namespace MediTwist.Domain.Insights;

public sealed record SampleUsageEvent(DateTime OccurredUtc, string EventType, string PersonaCode, string RoleCode,
    Guid? DepartmentId, Guid? PathwayId, string? Query, int? ResultCount, string LanguageCode);

public sealed record SampleDepartment(Guid DepartmentId, string SpecialtyCode, IReadOnlyList<Guid> PathwayIds, IReadOnlyList<string> AnsweredQueries);

/// <summary>
/// Deterministic sample usage for a workspace (stage S9): 30 days with a weekday pattern, spread
/// across departments and roles, including the "must return nothing" phrases so the content-gaps
/// insight has something to show. A fixed seed gives the same events on every rebuild.
/// </summary>
public static class SampleUsage
{
    private static readonly (string Persona, string Role)[] People =
    [
        ("doctor", "Clinician"), ("nurse", "Nurse"), ("pharmacist", "Pharmacist"), ("lead", "DepartmentLead"),
        ("approver1", "ClinicalApprover"), ("patient", "Patient")
    ];

    public static int Seed(string workspaceCode)
    {
        // Stable across processes (string.GetHashCode is randomised per process).
        unchecked
        {
            var h = 17;
            foreach (var c in workspaceCode) h = h * 31 + c;
            return h;
        }
    }

    public static IReadOnlyList<SampleUsageEvent> Generate(string workspaceCode, DateOnly lastDay, int days,
        IReadOnlyList<SampleDepartment> departments, IReadOnlyList<string> unansweredQueries)
    {
        var random = new Random(Seed(workspaceCode));
        var events = new List<SampleUsageEvent>();
        if (departments.Count == 0) return events;

        for (var d = days - 1; d >= 0; d--)
        {
            var day = lastDay.AddDays(-d);
            var weekend = day.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;
            var count = weekend ? 4 + random.Next(4) : 14 + random.Next(10);
            for (var i = 0; i < count; i++)
            {
                var dept = departments[random.Next(departments.Count)];
                var (persona, role) = People[random.Next(People.Length)];
                var time = day.ToDateTime(new TimeOnly(7 + random.Next(12), random.Next(60)), DateTimeKind.Utc);
                var language = random.Next(10) switch { 0 => "hi", 1 => "ar", _ => "en" };
                var roll = random.Next(100);
                if (roll < 45 && dept.AnsweredQueries.Count > 0)
                {
                    var q = dept.AnsweredQueries[random.Next(dept.AnsweredQueries.Count)];
                    events.Add(new(time, "Search", persona, role, dept.DepartmentId, null, q, 1 + random.Next(4), "en"));
                }
                else if (roll < 55 && unansweredQueries.Count > 0)
                {
                    var q = unansweredQueries[random.Next(unansweredQueries.Count)];
                    events.Add(new(time, "Search", persona, role, dept.DepartmentId, null, q, 0, "en"));
                }
                else if (roll < 90 && dept.PathwayIds.Count > 0)
                {
                    var p = dept.PathwayIds[random.Next(dept.PathwayIds.Count)];
                    events.Add(new(time, "ViewPathway", persona, role, dept.DepartmentId, p, null, null, language));
                }
                else
                {
                    events.Add(new(time, "PlayAudio", persona, role, dept.DepartmentId, null, null, null, language));
                }
            }
        }
        return events;
    }
}
