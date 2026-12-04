using MediTwist.Domain.Knowledge;

namespace MediTwist.Domain.Governance;

public sealed record MergeConflict(string Path, string Label, string? BaseValue, string? UniversalValue, string? LocalValue);

public sealed record MergeResult(PathwayDefinition Merged, IReadOnlyList<MergeConflict> Conflicts, IReadOnlyList<string> TakenFromUniversal, IReadOnlyList<string> KeptLocal);

/// <summary>
/// Three-way merge by field path between the base universal version a local variation was built
/// on, the new universal version and the local version.
///  - a field the local site did not change takes the new universal value;
///  - a field the local site adapted keeps the local value;
///  - a field changed on both sides (to different values) is a conflict: the local value is kept
///    and the conflict is listed for clinical review;
///  - a locked field always takes the universal value;
///  - fields follow the new universal structure: removed upstream means removed, added upstream means added.
/// </summary>
public static class PathwayMerge
{
    public static MergeResult Merge(PathwayDefinition baseUniversal, PathwayDefinition newUniversal, PathwayDefinition local)
    {
        var conflicts = new List<MergeConflict>();
        var fromUniversal = new List<string>();
        var keptLocal = new List<string>();
        var merged = new List<PathwayField>();

        foreach (var upstream in newUniversal.Fields)
        {
            var b = baseUniversal.Field(upstream.Path);
            var l = local.Field(upstream.Path);
            if (l is null || b is null || upstream.IsLocked)
            {
                merged.Add(upstream);
                if (b is null || !Same(b.Value, upstream.Value)) fromUniversal.Add(upstream.Path);
                continue;
            }

            var localChanged = !Same(b.Value, l.Value);
            var upstreamChanged = !Same(b.Value, upstream.Value);
            if (!localChanged)
            {
                merged.Add(upstream);
                if (upstreamChanged) fromUniversal.Add(upstream.Path);
            }
            else if (!upstreamChanged || Same(l.Value, upstream.Value))
            {
                merged.Add(upstream with { Value = l.Value });
                keptLocal.Add(upstream.Path);
            }
            else
            {
                merged.Add(upstream with { Value = l.Value });
                conflicts.Add(new MergeConflict(upstream.Path, upstream.Label, b.Value, upstream.Value, l.Value));
            }
        }

        var result = newUniversal with { Fields = merged, Title = local.Title };
        return new MergeResult(result, conflicts, fromUniversal, keptLocal);
    }

    private static bool Same(string? a, string? b) => string.Equals(a, b, StringComparison.Ordinal);
}
