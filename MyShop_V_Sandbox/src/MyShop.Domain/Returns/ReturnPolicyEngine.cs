namespace MyShop.Domain.Returns;

public enum ReturnReason { Unopened, OpenedHygiene, Faulty, TransitDamage, ChangedMind }
public enum ReturnOutcome { Refund, Points, Replacement, Refused }

public sealed record ReturnPolicy(int UnopenedWindowDays, bool OpenedHygieneReturnable, bool FaultyReplacementFirst,
    bool TransitDamageInstantReplace, decimal PointsBonusPct);

public sealed record ReturnDecision(IReadOnlyList<ReturnOutcome> Allowed, bool PhotoRequired, bool Instant, string Explanation)
{
    public bool IsRefused => Allowed.Count == 1 && Allowed[0] == ReturnOutcome.Refused;
}

public static class ReturnPolicyEngine
{
    public static ReturnDecision Decide(ReturnPolicy p, ReturnReason reason, int daysSinceDelivery, bool isHygieneItem)
    {
        switch (reason)
        {
            case ReturnReason.TransitDamage:
                return p.TransitDamageInstantReplace
                    ? new([ReturnOutcome.Replacement], true, true, "Damaged in transit: instant replacement once a photo is attached.")
                    : new([ReturnOutcome.Replacement, ReturnOutcome.Refund], true, false, "Damaged in transit: photo required.");
            case ReturnReason.Faulty:
                return p.FaultyReplacementFirst
                    ? new([ReturnOutcome.Replacement], false, false, "Faulty item: we replace it first.")
                    : new([ReturnOutcome.Refund, ReturnOutcome.Replacement], false, false, "Faulty item: refund or replacement.");
            case ReturnReason.OpenedHygiene:
                return p.OpenedHygieneReturnable || !isHygieneItem
                    ? new([ReturnOutcome.Refund, ReturnOutcome.Points], false, false, "Opened item accepted under this shop's policy.")
                    : new([ReturnOutcome.Refused], false, false, "Opened hygiene products cannot be returned.");
            case ReturnReason.Unopened:
            case ReturnReason.ChangedMind:
                if (daysSinceDelivery > p.UnopenedWindowDays)
                    return new([ReturnOutcome.Refused], false, false, $"The {p.UnopenedWindowDays}-day return window has passed.");
                if (reason == ReturnReason.ChangedMind && isHygieneItem && !p.OpenedHygieneReturnable)
                    return new([ReturnOutcome.Refused], false, false, "Opened hygiene products cannot be returned.");
                return new([ReturnOutcome.Refund, ReturnOutcome.Points], false, false,
                    $"Within {p.UnopenedWindowDays} days: refund to the original method, or points with a {p.PointsBonusPct:0.#}% bonus.");
            default:
                throw new ArgumentOutOfRangeException(nameof(reason));
        }
    }

    public static int PointsForRefund(decimal refund, decimal pointValue, decimal bonusPct) =>
        pointValue <= 0 ? 0 : (int)Math.Floor(refund / pointValue * (1 + bonusPct / 100m));
}
