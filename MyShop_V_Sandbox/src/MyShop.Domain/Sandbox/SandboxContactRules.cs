using System.Text.RegularExpressions;

namespace MyShop.Domain.Sandbox;

/// <summary>
/// No real personal data in the sandbox. Sign-up accepts only reserved test contacts:
/// phone numbers in the unassigned +999 country code, and e-mail addresses under the RFC 2606 / 6761
/// reserved names (example.com/.net/.org or any *.test domain).
/// </summary>
public static partial class SandboxContactRules
{
    [GeneratedRegex(@"^\+999\d{6,11}$")] private static partial Regex TestPhone();
    [GeneratedRegex(@"^[^@\s]+@([a-z0-9-]+\.)*(example\.(com|net|org)|[a-z0-9-]+\.test)$", RegexOptions.IgnoreCase)] private static partial Regex TestEmail();

    public static string Normalize(string contact) => contact.Trim().Replace(" ", "").Replace("-", "").ToLowerInvariant();

    public static void EnsureTestContact(string contact)
    {
        var c = Normalize(contact);
        if (c.StartsWith('+') ? TestPhone().IsMatch(c) : TestEmail().IsMatch(c)) return;
        throw new DomainException("contact_not_test",
            "Sandbox: use a test phone number (+999 followed by 6-11 digits) or an e-mail ending in .test or example.com.");
    }

    public static bool IsEmail(string contact) => contact.Contains('@');
}
