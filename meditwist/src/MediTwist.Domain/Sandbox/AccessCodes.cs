using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using MediTwist.Domain.Common;

namespace MediTwist.Domain.Sandbox;

/// <summary>
/// Access codes look like workspace-XXXX-XXXX-XXXX. The first part finds the workspace; the rest
/// is 12 Crockford base32 characters = 60 random bits from the system RandomNumberGenerator.
/// </summary>
public static partial class AccessCode
{
    private const string Alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // Crockford: no I, L, O, U

    [GeneratedRegex("^[a-z0-9]{3,32}$")] public static partial Regex WorkspaceCodePattern();

    public static string Generate(string workspaceCode)
    {
        EnsureWorkspaceCode(workspaceCode);
        Span<char> chars = stackalloc char[12];
        for (var i = 0; i < chars.Length; i++) chars[i] = Alphabet[RandomNumberGenerator.GetInt32(Alphabet.Length)];
        return $"{workspaceCode}-{chars[..4]}-{chars[4..8]}-{chars[8..]}";
    }

    public static void EnsureWorkspaceCode(string code)
    {
        if (!WorkspaceCodePattern().IsMatch(code))
            throw new RuleViolationException("workspace.code", "A workspace code is 3 to 32 lower-case letters and digits.");
    }

    /// <summary>Splits a typed code into workspace and secret, normalising case, spaces and look-alikes.</summary>
    public static (string Workspace, string Secret)? Parse(string? typed)
    {
        if (string.IsNullOrWhiteSpace(typed) || typed.Length > 80) return null;
        var text = typed.Trim();
        var dash = text.IndexOf('-');
        if (dash <= 0) return null;
        var workspace = text[..dash].ToLowerInvariant();
        if (!WorkspaceCodePattern().IsMatch(workspace)) return null;
        var secret = new StringBuilder();
        foreach (var ch in text[(dash + 1)..].ToUpperInvariant())
        {
            var c = ch switch { 'O' => '0', 'I' or 'L' => '1', _ => ch };
            if (c is '-' or ' ') continue;
            if (!Alphabet.Contains(c)) return null;
            secret.Append(c);
        }
        return secret.Length == 12 ? (workspace, secret.ToString()) : null;
    }
}

public sealed record HashedSecret(byte[] Hash, byte[] Salt, int Iterations)
{
    /// <summary>Compact form for an environment variable: pbkdf2$iterations$salt$hash (base64).</summary>
    public string ToCompact() => $"pbkdf2${Iterations}${Convert.ToBase64String(Salt)}${Convert.ToBase64String(Hash)}";

    public static HashedSecret? FromCompact(string? compact)
    {
        var parts = compact?.Split('$');
        if (parts is not { Length: 4 } || parts[0] != "pbkdf2" || !int.TryParse(parts[1], out var it)) return null;
        try { return new HashedSecret(Convert.FromBase64String(parts[3]), Convert.FromBase64String(parts[2]), it); }
        catch (FormatException) { return null; }
    }
}

/// <summary>PBKDF2-SHA256 with a per-workspace salt, compared in constant time.</summary>
public static class SecretHasher
{
    public const int DefaultIterations = 210_000;

    public static HashedSecret Hash(string secret, int iterations = DefaultIterations)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        return new HashedSecret(Derive(secret, salt, iterations), salt, iterations);
    }

    public static bool Verify(string secret, HashedSecret stored) =>
        CryptographicOperations.FixedTimeEquals(Derive(secret, stored.Salt, stored.Iterations), stored.Hash);

    private static byte[] Derive(string secret, byte[] salt, int iterations) =>
        Rfc2898DeriveBytes.Pbkdf2(Encoding.UTF8.GetBytes(secret), salt, iterations, HashAlgorithmName.SHA256, 32);
}

/// <summary>Ten failures lock a workspace for fifteen minutes.</summary>
public static class LockoutPolicy
{
    public const int MaxFailures = 10;
    public static readonly TimeSpan LockFor = TimeSpan.FromMinutes(15);

    public static bool IsLocked(DateTime? lockedUntilUtc, DateTime nowUtc) => lockedUntilUtc is { } until && until > nowUtc;

    /// <summary>Returns the failures to store and, when the limit is reached, the lock end.</summary>
    public static (int Failures, DateTime? LockedUntilUtc) AfterFailure(int failuresBefore, DateTime nowUtc)
    {
        var failures = failuresBefore + 1;
        return failures >= MaxFailures ? (0, nowUtc + LockFor) : (failures, null);
    }
}

public enum WorkspaceStatus { Active, Expired, Disabled }

public static class WorkspaceRules
{
    /// <summary>Why entry is refused, or null when the workspace can be entered.</summary>
    public static string? EntryRefusal(WorkspaceStatus status, DateTime expiresUtc, DateTime nowUtc) => status switch
    {
        WorkspaceStatus.Disabled => "This workspace has been disabled. Please contact the MediTwist team.",
        WorkspaceStatus.Expired => "This workspace has expired. Please contact the MediTwist team for a new access code.",
        _ when expiresUtc <= nowUtc => "This workspace has expired. Please contact the MediTwist team for a new access code.",
        _ => null
    };
}
