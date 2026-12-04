namespace MyShop.Domain.Sourcing;

public sealed record Weights(decimal Price, decimal Lead, decimal Moq, decimal Quality)
{
    public void Validate()
    {
        if (Price < 0 || Lead < 0 || Moq < 0 || Quality < 0 || Math.Abs(Price + Lead + Moq + Quality - 1m) > 0.0005m)
            throw new DomainException("weights_invalid", "Weights must be positive and add up to 1.");
    }
}

public sealed record BidInput(int BidId, string Partner, decimal UnitCost, int LeadTimeDays, int Moq, decimal QualityScore);

public sealed record ScoreLine(string Criterion, decimal Raw, decimal Normalised, decimal Weight, decimal Contribution, string Explanation);

public sealed record RankedBid(int Rank, BidInput Bid, decimal Score, IReadOnlyList<ScoreLine> Lines);

/// <summary>Normalised weighted scoring: best value on each criterion scores 1; others score relative to it.</summary>
public static class BidRanking
{
    public static IReadOnlyList<RankedBid> Rank(IReadOnlyList<BidInput> bids, Weights w)
    {
        w.Validate();
        if (bids.Count == 0) return [];
        var minCost = bids.Min(b => b.UnitCost);
        var minLead = bids.Min(b => b.LeadTimeDays);
        var minMoq = bids.Min(b => b.Moq);
        var scored = bids.Select(b =>
        {
            var lines = new List<ScoreLine>
            {
                Line("Price", b.UnitCost, minCost / b.UnitCost, w.Price, $"{b.UnitCost:0.00} per unit vs best {minCost:0.00}"),
                Line("Lead time", b.LeadTimeDays, (decimal)minLead / b.LeadTimeDays, w.Lead, $"{b.LeadTimeDays} days vs best {minLead}"),
                Line("MOQ", b.Moq, (decimal)minMoq / b.Moq, w.Moq, $"minimum order {b.Moq} vs best {minMoq}"),
                Line("Quality", b.QualityScore, b.QualityScore / 5m, w.Quality, $"quality {b.QualityScore:0.0} / 5"),
            };
            return (Bid: b, Score: Math.Round(lines.Sum(l => l.Contribution), 4), Lines: (IReadOnlyList<ScoreLine>)lines);
        })
        .OrderByDescending(x => x.Score).ThenBy(x => x.Bid.UnitCost).ThenBy(x => x.Bid.BidId).ToList();
        return scored.Select((x, i) => new RankedBid(i + 1, x.Bid, x.Score, x.Lines)).ToList();
    }

    private static ScoreLine Line(string c, decimal raw, decimal norm, decimal weight, string why)
    {
        norm = Math.Round(norm, 4);
        return new ScoreLine(c, raw, norm, weight, Math.Round(norm * weight, 4), why);
    }

    public static decimal Savings(decimal targetPrice, decimal unitCost, int qty) => Math.Max(0, (targetPrice - unitCost) * qty);
}
