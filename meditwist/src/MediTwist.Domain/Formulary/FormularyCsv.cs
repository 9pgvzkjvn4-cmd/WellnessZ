using System.Text;
using MediTwist.Domain.Common;

namespace MediTwist.Domain.Formulary;

public sealed record FormularyLine(string GenericName, string BrandName, string Form, bool Restricted)
{
    public string Key => $"{GenericName.ToLowerInvariant()}|{BrandName.ToLowerInvariant()}|{Form.ToLowerInvariant()}";
}

public sealed record FormularyDiff(IReadOnlyList<FormularyLine> Added, IReadOnlyList<(FormularyLine Before, FormularyLine After)> Changed, IReadOnlyList<FormularyLine> Removed, int Unchanged);

/// <summary>
/// Parses a local formulary CSV with the columns genericName, brandName, form, restricted.
/// Limits: 1 MB, 5,000 rows, UTF-8. Any cell starting with = + - or @ is refused (formula
/// injection), as are tab and carriage-return prefixes.
/// </summary>
public static class FormularyCsv
{
    public const int MaxBytes = 1024 * 1024;
    public const int MaxRows = 5000;
    private static readonly string[] Header = ["genericName", "brandName", "form", "restricted"];

    public static IReadOnlyList<FormularyLine> Parse(byte[] bytes)
    {
        if (bytes.Length == 0) throw new RuleViolationException("formulary.empty", "The file is empty.");
        if (bytes.Length > MaxBytes) throw new RuleViolationException("formulary.size", "The file is larger than 1 MB.");
        string text;
        try { text = new UTF8Encoding(false, true).GetString(bytes); }
        catch (DecoderFallbackException) { throw new RuleViolationException("formulary.encoding", "The file must be UTF-8 text."); }
        text = text.TrimStart('﻿');

        var rows = ReadRows(text).ToList();
        if (rows.Count == 0 || !rows[0].Select(h => h.Trim()).SequenceEqual(Header, StringComparer.OrdinalIgnoreCase))
            throw new RuleViolationException("formulary.header", "The first line must be: genericName,brandName,form,restricted");
        if (rows.Count - 1 > MaxRows) throw new RuleViolationException("formulary.rows", $"The file has more than {MaxRows} rows.");

        var lines = new List<FormularyLine>();
        var seen = new HashSet<string>();
        for (var i = 1; i < rows.Count; i++)
        {
            var row = rows[i];
            if (row.All(string.IsNullOrWhiteSpace)) continue;
            var lineNo = i + 1;
            if (row.Count != 4) throw new RuleViolationException("formulary.columns", $"Line {lineNo} must have 4 columns.");
            foreach (var cell in row)
            {
                if (cell.Length > 0 && (cell[0] is '=' or '+' or '-' or '@' or '\t' or '\r'))
                    throw new RuleViolationException("formulary.injection", $"Line {lineNo}: a cell may not start with = + - or @ (\"{Truncate(cell)}\").");
                if (cell.Length > 120) throw new RuleViolationException("formulary.length", $"Line {lineNo}: a cell is longer than 120 characters.");
            }
            var restricted = row[3].Trim().ToLowerInvariant() switch
            {
                "yes" or "true" or "y" or "1" => true,
                "no" or "false" or "n" or "0" or "" => false,
                _ => throw new RuleViolationException("formulary.restricted", $"Line {lineNo}: restricted must be yes or no.")
            };
            if (string.IsNullOrWhiteSpace(row[0])) throw new RuleViolationException("formulary.generic", $"Line {lineNo}: genericName is required.");
            var line = new FormularyLine(row[0].Trim(), row[1].Trim(), row[2].Trim(), restricted);
            if (!seen.Add(line.Key)) throw new RuleViolationException("formulary.duplicate", $"Line {lineNo} repeats an earlier line.");
            lines.Add(line);
        }
        return lines;
    }

    public static FormularyDiff Diff(IReadOnlyList<FormularyLine> current, IReadOnlyList<FormularyLine> proposed)
    {
        var before = current.ToDictionary(l => l.Key);
        var after = proposed.ToDictionary(l => l.Key);
        var added = proposed.Where(l => !before.ContainsKey(l.Key)).ToList();
        var removed = current.Where(l => !after.ContainsKey(l.Key)).ToList();
        var changed = proposed.Where(l => before.TryGetValue(l.Key, out var b) && b.Restricted != l.Restricted)
            .Select(l => (before[l.Key], l)).ToList();
        var unchanged = proposed.Count(l => before.TryGetValue(l.Key, out var b) && b.Restricted == l.Restricted);
        return new FormularyDiff(added, changed, removed, unchanged);
    }

    private static string Truncate(string s) => s.Length > 20 ? s[..20] + "…" : s;

    /// <summary>Minimal RFC 4180 reader: quoted cells, doubled quotes, CRLF or LF.</summary>
    private static IEnumerable<List<string>> ReadRows(string text)
    {
        var row = new List<string>();
        var cell = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < text.Length; i++)
        {
            var c = text[i];
            if (quoted)
            {
                if (c == '"' && i + 1 < text.Length && text[i + 1] == '"') { cell.Append('"'); i++; }
                else if (c == '"') quoted = false;
                else cell.Append(c);
            }
            else if (c == '"' && cell.Length == 0) quoted = true;
            else if (c == ',') { row.Add(cell.ToString()); cell.Clear(); }
            else if (c == '\n' || (c == '\r' && i + 1 < text.Length && text[i + 1] == '\n'))
            {
                if (c == '\r') i++;
                row.Add(cell.ToString()); cell.Clear();
                yield return row; row = [];
            }
            else cell.Append(c);
        }
        if (cell.Length > 0 || row.Count > 0) { row.Add(cell.ToString()); yield return row; }
    }
}
