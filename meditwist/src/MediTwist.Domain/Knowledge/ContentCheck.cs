using System.Text.RegularExpressions;

namespace MediTwist.Domain.Knowledge;

/// <summary>
/// The automated content check for illustrative packs (stage S4). It fails when a title lacks
/// "(illustrative)", when a Dose field or any text holds a number with a dose unit without
/// clinicianSupplied, when plain-language text holds a dose, or when an item is missing from the
/// review log.
/// </summary>
public static partial class ContentCheck
{
    public const string IllustrativeSuffix = "(illustrative)";

    [GeneratedRegex(@"\b\d+(\.\d+)?\s*(mg|mcg|µg|micrograms?|g|grams?|ml|mL|L|units?|IU|mmol|mg/kg|tablets?|puffs?|drops?)\b", RegexOptions.IgnoreCase)]
    public static partial Regex DosePattern();

    public static IReadOnlyList<string> Check(PackDocument pack, string? reviewLog = null)
    {
        var problems = new List<string>();
        void Text(string where, string? text)
        {
            if (!string.IsNullOrEmpty(text) && DosePattern().IsMatch(text))
                problems.Add($"{pack.PackCode} {where}: contains a numeric dose \"{DosePattern().Match(text).Value}\".");
        }

        foreach (var card in pack.Cards)
        {
            if (!card.Title.TrimEnd().EndsWith(IllustrativeSuffix, StringComparison.Ordinal))
                problems.Add($"{pack.PackCode} card {card.CardId}: title lacks \"{IllustrativeSuffix}\".");
            Text($"card {card.CardId} title", card.Title);
            Text($"card {card.CardId} statement", card.Statement);
            Text($"card {card.CardId} plain language", card.PlainLanguage);
            foreach (var t in card.Translations)
            {
                if (!t.Title.TrimEnd().EndsWith(IllustrativeSuffix, StringComparison.Ordinal))
                    problems.Add($"{pack.PackCode} card {card.CardId} ({t.LanguageCode}): title lacks \"{IllustrativeSuffix}\".");
                Text($"card {card.CardId} ({t.LanguageCode})", t.Statement + " " + t.PlainLanguage);
            }
            if (reviewLog is not null && !reviewLog.Contains(card.CardId.ToString(), StringComparison.OrdinalIgnoreCase))
                problems.Add($"{pack.PackCode} card {card.CardId}: missing from the review log.");
        }

        foreach (var p in pack.Pathways)
        {
            var d = p.Definition;
            if (!d.Title.TrimEnd().EndsWith(IllustrativeSuffix, StringComparison.Ordinal))
                problems.Add($"{pack.PackCode} pathway {d.Code}: title lacks \"{IllustrativeSuffix}\".");
            foreach (var f in d.Fields)
            {
                var hasDose = f.Value is not null && DosePattern().IsMatch(f.Value + " " + f.Unit);
                if (f.Section == Sections.Dose && hasDose && !f.ClinicianSupplied)
                    problems.Add($"{pack.PackCode} pathway {d.Code} field {f.Path}: Dose field holds a number with a unit and is not clinician-supplied.");
                else if (f.Section == Sections.PlainLanguage && hasDose)
                    problems.Add($"{pack.PackCode} pathway {d.Code} field {f.Path}: plain-language field holds a dose.");
                else if (hasDose && !f.ClinicianSupplied)
                    problems.Add($"{pack.PackCode} pathway {d.Code} field {f.Path}: holds a numeric dose.");
            }
            if (reviewLog is not null && !reviewLog.Contains(p.PathwayId.ToString(), StringComparison.OrdinalIgnoreCase))
                problems.Add($"{pack.PackCode} pathway {d.Code}: missing from the review log.");
        }
        return problems;
    }
}
