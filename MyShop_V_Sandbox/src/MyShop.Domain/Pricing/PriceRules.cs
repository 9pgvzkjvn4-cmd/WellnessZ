namespace MyShop.Domain.Pricing;

public static class PriceRules
{
    /// <summary>Price must be &gt; 0 and within ±50 % of the reference price unless an override reason is given.</summary>
    public static void Validate(decimal price, decimal referencePrice, string? overrideReason)
    {
        if (price <= 0) throw new DomainException("price_invalid", "Price must be greater than zero.");
        if (referencePrice <= 0) return;
        var ratio = price / referencePrice;
        if ((ratio < 0.5m || ratio > 1.5m) && string.IsNullOrWhiteSpace(overrideReason))
            throw new DomainException("price_out_of_band",
                $"Price {price:0.00} is outside ±50% of the reference price {referencePrice:0.00}; give an override reason.");
    }
}
