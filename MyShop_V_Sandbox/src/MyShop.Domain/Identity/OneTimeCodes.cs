using System.Security.Cryptography;
using System.Text;

namespace MyShop.Domain.Identity;

public static class OneTimeCodes
{
    public static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(5);
    public const int MaxAttempts = 5;

    public static string NewCode() => RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");

    public static byte[] Hash(string code, byte[] salt) =>
        SHA256.HashData([.. salt, .. Encoding.ASCII.GetBytes(code)]);

    public static bool Matches(string code, byte[] salt, byte[] hash) =>
        CryptographicOperations.FixedTimeEquals(Hash(code, salt), hash);
}

/// <summary>PBKDF2 password hashing (format: iterations.salt.hash, base64).</summary>
public static class Passwords
{
    private const int Iterations = 100_000;

    public static string Hash(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, Iterations, HashAlgorithmName.SHA256, 32);
        return $"{Iterations}.{Convert.ToBase64String(salt)}.{Convert.ToBase64String(hash)}";
    }

    public static bool Verify(string password, string stored)
    {
        var parts = stored.Split('.');
        if (parts.Length != 3) return false;
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, Convert.FromBase64String(parts[1]), int.Parse(parts[0]), HashAlgorithmName.SHA256, 32);
        return CryptographicOperations.FixedTimeEquals(hash, Convert.FromBase64String(parts[2]));
    }
}
