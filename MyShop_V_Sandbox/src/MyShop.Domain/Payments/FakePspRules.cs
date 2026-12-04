namespace MyShop.Domain.Payments;

public enum PaymentOutcome { Approved, Declined, InsufficientFunds, Challenge }

/// <summary>Sandbox PSP test cards (same convention as common PSP test modes).</summary>
public static class FakePspRules
{
    public const string Approve = "4242424242424242";
    public const string Decline = "4000000000000002";
    public const string Insufficient = "4000000000009995";
    public const string ThreeDsChallenge = "4000000000003220";

    public static PaymentOutcome ForCard(string pan)
    {
        var digits = new string(pan.Where(char.IsAsciiDigit).ToArray());
        if (digits.Length is < 13 or > 19 || !Luhn(digits))
            throw new DomainException("card_invalid", "The card number is not valid.");
        return digits switch
        {
            Decline => PaymentOutcome.Declined,
            Insufficient => PaymentOutcome.InsufficientFunds,
            ThreeDsChallenge => PaymentOutcome.Challenge,
            _ => PaymentOutcome.Approved,
        };
    }

    /// <summary>Wallets always approve; BNPL declines above the sandbox limit.</summary>
    public static PaymentOutcome ForMethod(string method, decimal amount) => method switch
    {
        "BNPL" when amount > 1000m => PaymentOutcome.Declined,
        _ => PaymentOutcome.Approved,
    };

    public static bool Luhn(string digits)
    {
        var sum = 0; var alt = false;
        for (var i = digits.Length - 1; i >= 0; i--)
        {
            var n = digits[i] - '0';
            if (alt) { n *= 2; if (n > 9) n -= 9; }
            sum += n; alt = !alt;
        }
        return sum % 10 == 0;
    }

    public static string Last4(string pan) { var d = new string(pan.Where(char.IsAsciiDigit).ToArray()); return d[^4..]; }
}
