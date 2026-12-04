using MyShop.Application;

namespace MyShop.Infrastructure.Production;

// Production adapters plug in behind the same ports later (real PSP, SMS gateway, courier API, search engine).
// They are deliberately not implemented in the sandbox; the API refuses to start in Production with Sandbox:Enabled.

public sealed class NotConfiguredPaymentProvider : IPaymentProvider
{
    public string Name => "Production PSP (not configured)";
    public (string Token, string Brand, string Last4) Tokenize(string pan, string expiry, string cvc) => throw new NotSupportedException("Configure a production PSP adapter (hosted fields).");
    public PaymentResult Authorize(string method, string? token, decimal amount, string currency, string idempotencyKey) => throw new NotSupportedException("Configure a production PSP adapter.");
    public PaymentResult CompleteChallenge(string pspReference, bool success) => throw new NotSupportedException("Configure a production PSP adapter.");
}
