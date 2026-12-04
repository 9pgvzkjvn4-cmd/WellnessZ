using System.Globalization;
using MediTwist.Domain.Common;
using MediTwist.Domain.Knowledge;

namespace MediTwist.Domain.Governance;

public enum ChangeClass { Stricter, Neutral, Looser }

public sealed record FieldChange(string Path, string Label, string? From, string? To, ChangeClass Class);

public sealed record Classification(ChangeClass Overall, IReadOnlyList<FieldChange> Changes)
{
    public bool HasChanges => Changes.Count > 0;
}

/// <summary>
/// Classifies a proposed pathway against its base: a threshold moved in its stricterWhen direction
/// is stricter, the other way is looser, any other edit is neutral. Locked fields cannot change and
/// fields cannot be added or removed. Thresholds must stay numbers with the same unit.
/// </summary>
public static class ChangeClassifier
{
    public static Classification Classify(PathwayDefinition baseline, PathwayDefinition proposed, PathwayDefinition? lockedSource = null)
    {
        var basePaths = baseline.Fields.Select(f => f.Path).ToHashSet();
        var proposedPaths = proposed.Fields.Select(f => f.Path).ToHashSet();
        var added = proposedPaths.Except(basePaths).ToList();
        var removed = basePaths.Except(proposedPaths).ToList();
        if (added.Count > 0) throw new RuleViolationException("change.fieldAdded", $"Fields cannot be added: {string.Join(", ", added)}.");
        if (removed.Count > 0) throw new RuleViolationException("change.fieldRemoved", $"Fields cannot be removed: {string.Join(", ", removed)}.");

        var changes = new List<FieldChange>();
        foreach (var before in baseline.Fields)
        {
            var after = proposed.Field(before.Path)!;
            if (after.Kind != before.Kind || after.Section != before.Section || after.IsLocked != before.IsLocked
                || after.StricterWhen != before.StricterWhen || after.Unit != before.Unit)
                throw new RuleViolationException("change.structure", $"Only the value of {before.Path} may change, not its kind, section, unit or lock.");
            if (string.Equals(before.Value, after.Value, StringComparison.Ordinal)) continue;

            if (before.IsLocked)
            {
                // A merge may take the new universal value of a locked field; nobody else may change it.
                var universal = lockedSource?.Field(before.Path);
                if (universal is null || !string.Equals(universal.Value, after.Value, StringComparison.Ordinal))
                    throw new RuleViolationException("change.locked", $"{before.Label} is locked and cannot be changed locally.");
                changes.Add(new FieldChange(before.Path, before.Label, before.Value, after.Value, ChangeClass.Neutral));
                continue;
            }

            changes.Add(new FieldChange(before.Path, before.Label, before.Value, after.Value, ClassifyField(before, after)));
        }

        var overall = changes.Any(c => c.Class == ChangeClass.Looser) ? ChangeClass.Looser
            : changes.Any(c => c.Class == ChangeClass.Stricter) ? ChangeClass.Stricter
            : ChangeClass.Neutral;
        return new Classification(overall, changes);
    }

    private static ChangeClass ClassifyField(PathwayField before, PathwayField after)
    {
        if (before.Kind != "Threshold") return ChangeClass.Neutral;
        var from = ParseNumber(before);
        var to = ParseNumber(after);
        if (to == from) return ChangeClass.Neutral;
        return before.StricterWhen switch
        {
            "Lower" => to < from ? ChangeClass.Stricter : ChangeClass.Looser,
            "Higher" => to > from ? ChangeClass.Stricter : ChangeClass.Looser,
            _ => ChangeClass.Neutral
        };
    }

    public static decimal ParseNumber(PathwayField field)
    {
        if (!decimal.TryParse(field.Value, NumberStyles.Number, CultureInfo.InvariantCulture, out var n))
            throw new RuleViolationException("change.threshold", $"{field.Label} must be a number in {field.Unit}.");
        if (n <= 0 || n > 100000)
            throw new RuleViolationException("change.threshold", $"{field.Label} must be a positive number in {field.Unit}.");
        return n;
    }
}
