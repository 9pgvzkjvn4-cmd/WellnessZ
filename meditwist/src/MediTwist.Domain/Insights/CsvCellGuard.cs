namespace MediTwist.Domain.Insights;

/// <summary>
/// Makes exported cells safe to open in a spreadsheet: a cell starting with = + - @ tab or
/// carriage return is prefixed with an apostrophe, and every cell is quoted.
/// </summary>
public static class CsvCellGuard
{
    public static string Cell(string? value)
    {
        var v = value ?? "";
        if (v.Length > 0 && (v[0] is '=' or '+' or '-' or '@' or '\t' or '\r')) v = "'" + v;
        return "\"" + v.Replace("\"", "\"\"") + "\"";
    }

    public static string Row(IEnumerable<string?> cells) => string.Join(",", cells.Select(Cell));
}
