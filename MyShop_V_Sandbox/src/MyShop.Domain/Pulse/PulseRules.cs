namespace MyShop.Domain.Pulse;

public enum VoteAnswer { WouldBuy, WouldBuyLower, NotForMe }

public sealed record VoteContext(int UserId, bool AccountVerified, DateTime AccountCreatedAt, string DeviceFingerprint,
    string District, DateTime At, int RecentVotesFromDevice, string? LastVoteDistrict, DateTime? LastVoteAt);

public sealed record FraudVerdict(bool Exclude, string? RuleCode, string? Reason);

/// <summary>Sandbox IFraudScorer rules. Excluded votes are kept with a reason, never silently deleted.</summary>
public static class PulseFraudRules
{
    public const int DeviceBurstLimit = 5;          // votes from one device fingerprint in 10 minutes
    public static readonly TimeSpan MinAccountAge = TimeSpan.FromHours(24);
    public static readonly TimeSpan TravelWindow = TimeSpan.FromMinutes(10);

    public static FraudVerdict Score(VoteContext c)
    {
        if (!c.AccountVerified)
            throw new DomainException("account_unverified", "Only verified accounts can vote.", 403);
        if (c.RecentVotesFromDevice >= DeviceBurstLimit)
            return new(true, "DEVICE_BURST", $"More than {DeviceBurstLimit} votes from one device within 10 minutes.");
        if (c.At - c.AccountCreatedAt < MinAccountAge)
            return new(true, "NEW_ACCOUNT", "Account younger than 24 hours.");
        if (c.LastVoteAt is not null && c.LastVoteDistrict is not null && c.LastVoteDistrict != c.District && c.At - c.LastVoteAt < TravelWindow)
            return new(true, "IMPOSSIBLE_TRAVEL", $"Voted from {c.LastVoteDistrict} and {c.District} within 10 minutes.");
        return new(false, null, null);
    }

    public static bool IsCommitted(VoteAnswer a) => a is VoteAnswer.WouldBuy or VoteAnswer.WouldBuyLower;
    public static bool CrossesThreshold(int committedBuyers, int threshold) => committedBuyers >= threshold;
}
