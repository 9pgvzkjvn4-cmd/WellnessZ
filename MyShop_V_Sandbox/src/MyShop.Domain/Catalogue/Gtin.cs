namespace MyShop.Domain.Catalogue;

/// <summary>GTIN-8/12/13/14 handling. Everything is stored as GTIN-14.</summary>
public static class Gtin
{
    public static int CheckDigit(ReadOnlySpan<char> first13)
    {
        if (first13.Length != 13) throw new ArgumentException("Expected 13 digits.", nameof(first13));
        var sum = 0;
        for (var i = 0; i < 13; i++)
        {
            var d = first13[i] - '0';
            if (d is < 0 or > 9) throw new ArgumentException("Digits only.", nameof(first13));
            sum += d * (i % 2 == 0 ? 3 : 1);
        }
        return (10 - sum % 10) % 10;
    }

    public static bool IsValid(string? gtin)
    {
        if (string.IsNullOrEmpty(gtin) || gtin.Length is not (8 or 12 or 13 or 14) || !gtin.All(char.IsAsciiDigit)) return false;
        var g = gtin.PadLeft(14, '0');
        return CheckDigit(g.AsSpan(0, 13)) == g[13] - '0';
    }

    public static string Normalize(string gtin)
    {
        if (!IsValid(gtin)) throw new DomainException("gtin_invalid", $"'{gtin}' is not a valid GTIN.");
        return gtin.PadLeft(14, '0');
    }

    /// <summary>Builds a GTIN-14 from a 12-digit body (prefix + item reference), appending the check digit.</summary>
    public static string FromBody13(string body13) => body13 + CheckDigit(body13);
}
