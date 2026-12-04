using MyShop.Domain;
using MyShop.Domain.Catalogue;
using MyShop.Domain.Identity;
using MyShop.Domain.Loyalty;
using MyShop.Domain.Payments;
using MyShop.Domain.Pricing;
using MyShop.Domain.Pulse;
using MyShop.Domain.Returns;
using MyShop.Domain.Sandbox;
using MyShop.Domain.Sourcing;

namespace MyShop.Tests;

public class GtinAndCardTests
{
    [Theory]
    [InlineData("03600551145914", true)]
    [InlineData("03600551145915", false)]
    [InlineData("4006381333931", true)] // GTIN-13, normalised to 14 digits
    public void Gtin_check_digit(string gtin, bool valid) => Assert.Equal(valid, Gtin.IsValid(gtin));

    [Fact]
    public void Gtin_from_body_is_valid() => Assert.True(Gtin.IsValid(Gtin.FromBody13("0291000000091")));

    [Theory]
    [InlineData("4242 4242 4242 4242", PaymentOutcome.Approved)]
    [InlineData("4000000000000002", PaymentOutcome.Declined)]
    [InlineData("4000000000009995", PaymentOutcome.InsufficientFunds)]
    [InlineData("4000 0000 0000 3220", PaymentOutcome.Challenge)]
    public void FakePsp_test_cards(string pan, PaymentOutcome expected) => Assert.Equal(expected, FakePspRules.ForCard(pan));

    [Fact]
    public void FakePsp_rejects_non_luhn() => Assert.Throws<DomainException>(() => FakePspRules.ForCard("4242424242424241"));
}

public class SandboxRulesTests
{
    [Theory]
    [InlineData("+999 600 000 001")]
    [InlineData("anna@example.com")]
    [InlineData("owner@demo-paris.myshop.test")]
    public void Test_contacts_are_accepted(string c) => SandboxContactRules.EnsureTestContact(c);

    [Theory]
    [InlineData("+33612345678")]
    [InlineData("someone@gmail.com")]
    public void Real_contacts_are_refused(string c) => Assert.Throws<DomainException>(() => SandboxContactRules.EnsureTestContact(c));

    [Fact]
    public void Totp_round_trip()
    {
        var secret = Totp.NewSecret();
        var now = DateTimeOffset.UtcNow;
        Assert.True(Totp.Verify(secret, Totp.Code(secret, now), now));
        Assert.False(Totp.Verify(secret, "000000", now.AddDays(1)) && Totp.Verify(secret, "000001", now.AddDays(1)));
    }

    [Fact]
    public void Password_hash_verifies()
    {
        var h = Passwords.Hash("Demo-123456");
        Assert.True(Passwords.Verify("Demo-123456", h));
        Assert.False(Passwords.Verify("demo-123456", h));
    }
}

public class PricingTests
{
    [Theory]
    [InlineData("EUR", 10, 1.0, 9.99)]
    [InlineData("INR", 10, 1.0, 899)]
    public void Shelf_price_endings(string cur, decimal refEur, decimal mult, decimal expected) =>
        Assert.Equal(expected, ReferencePricing.ShelfPrice(refEur, cur, mult));

    [Fact]
    public void Price_far_from_reference_needs_reason()
    {
        Assert.Throws<DomainException>(() => PriceRules.Validate(30m, 10m, null));
        PriceRules.Validate(30m, 10m, "Limited edition");
        PriceRules.Validate(11m, 10m, null);
    }
}

public class PulseTests
{
    static VoteContext Ctx(int recent = 0, double ageHours = 48, string? lastDistrict = null, double? lastMinutesAgo = null)
    {
        var now = new DateTime(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);
        return new(1, true, now.AddHours(-ageHours), "dev", "D1", now, recent, lastDistrict, lastMinutesAgo is null ? null : now.AddMinutes(-lastMinutesAgo.Value));
    }

    [Fact] public void Normal_vote_counts() => Assert.False(PulseFraudRules.Score(Ctx()).Exclude);
    [Fact] public void Device_burst_is_excluded() => Assert.Equal("DEVICE_BURST", PulseFraudRules.Score(Ctx(recent: 5)).RuleCode);
    [Fact] public void New_account_is_excluded() => Assert.Equal("NEW_ACCOUNT", PulseFraudRules.Score(Ctx(ageHours: 2)).RuleCode);
    [Fact] public void Impossible_travel_is_excluded() => Assert.Equal("IMPOSSIBLE_TRAVEL", PulseFraudRules.Score(Ctx(lastDistrict: "D2", lastMinutesAgo: 3)).RuleCode);
    [Fact] public void Unverified_cannot_vote() => Assert.Throws<DomainException>(() => PulseFraudRules.Score(Ctx() with { AccountVerified = false }));

    [Fact]
    public void Threshold_and_commitment()
    {
        Assert.True(PulseFraudRules.IsCommitted(VoteAnswer.WouldBuyLower));
        Assert.False(PulseFraudRules.IsCommitted(VoteAnswer.NotForMe));
        Assert.True(PulseFraudRules.CrossesThreshold(500, 500));
        Assert.False(PulseFraudRules.CrossesThreshold(499, 500));
    }
}

public class SourcingTests
{
    [Fact]
    public void Ranking_prefers_best_weighted_score_and_explains()
    {
        var bids = new List<BidInput>
        {
            new(1, "Cheap but slow", 9.0m, 20, 100, 3.5m),
            new(2, "Balanced", 9.5m, 5, 100, 4.5m),
            new(3, "Expensive", 15m, 3, 50, 4.8m),
        };
        var ranked = BidRanking.Rank(bids, new Weights(0.5m, 0.2m, 0.1m, 0.2m));
        Assert.Equal(2, ranked[0].Bid.BidId);
        Assert.Equal([1, 2, 3], ranked.Select(r => r.Rank));
        Assert.Equal([2, 3, 1], ranked.Select(r => r.Bid.BidId));
        Assert.All(ranked, r => Assert.Equal(4, r.Lines.Count));
    }

    [Fact]
    public void Weights_must_sum_to_one() => Assert.ThrowsAny<Exception>(() => new Weights(0.5m, 0.5m, 0.5m, 0.5m).Validate());

    [Fact]
    public void Savings_never_negative() => Assert.Equal(0, BidRanking.Savings(10m, 11m, 100));
}

public class LoyaltyTests
{
    static readonly Tier Member = new("MEMBER", "Member", 0, 1m), Gold = new("GOLD", "Gold", 3000, 1.5m);
    static readonly DateTime At = new(2026, 11, 1, 10, 0, 0, DateTimeKind.Utc);
    static LoyaltyRule Rule(int id, string cond, decimal mult = 1, string funded = "Tenant", string? brand = null) =>
        new(id, $"r{id}", RuleCondition.Parse(cond), 1m, mult, funded, brand, At.AddDays(-1), At.AddDays(1));
    static readonly EvalOrder Order = new(At, 1, "Online", [new("1", "Solenne", 91010101, 91010000, 20m), new("2", "Other", 92010101, 92010000, 10m)]);

    [Fact]
    public void Base_earn_uses_tier_multiplier()
    {
        Assert.Equal(30, LoyaltyEngine.Evaluate(Order, [Rule(1, "{}")], Member).Single().Points);
        Assert.Equal(45, LoyaltyEngine.Evaluate(Order, [Rule(1, "{}")], Gold).Single().Points);
    }

    [Fact]
    public void Brand_funded_bonus_applies_to_brand_lines_only_and_ignores_tier()
    {
        var e = LoyaltyEngine.Evaluate(Order, [Rule(1, "{}"), Rule(2, """{"brand":"Solenne"}""", 2, "Brand", "Solenne")], Gold);
        var bonus = e.Single(x => x.Type == "Bonus");
        Assert.Equal(40, bonus.Points);
        Assert.Equal("Brand", bonus.FundedBy);
    }

    [Fact]
    public void Unknown_condition_members_are_rejected() => Assert.ThrowsAny<Exception>(() => RuleCondition.Parse("""{"brickPrefix":"91"}"""));

    [Fact]
    public void Burn_capped_at_half_the_basket() => Assert.Equal(500, LoyaltyEngine.MaxBurn(10_000, 10m, 0.01m));
}

public class ReturnsTests
{
    static readonly ReturnPolicy P = new(30, false, true, true, 10m);

    [Fact] public void Unopened_within_window() => Assert.Contains(ReturnOutcome.Refund, ReturnPolicyEngine.Decide(P, ReturnReason.Unopened, 10, false).Allowed);
    [Fact] public void Outside_window_refused() => Assert.True(ReturnPolicyEngine.Decide(P, ReturnReason.Unopened, 31, false).IsRefused);
    [Fact] public void Opened_hygiene_refused() => Assert.True(ReturnPolicyEngine.Decide(P, ReturnReason.OpenedHygiene, 1, true).IsRefused);
    [Fact] public void Transit_damage_instant_with_photo()
    {
        var d = ReturnPolicyEngine.Decide(P, ReturnReason.TransitDamage, 1, true);
        Assert.True(d.Instant); Assert.True(d.PhotoRequired);
    }
    [Fact] public void Points_bonus() => Assert.Equal(1100, ReturnPolicyEngine.PointsForRefund(10m, 0.01m, 10m));
}
