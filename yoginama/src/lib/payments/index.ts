/**
 * Payment provider boundary. The sandbox uses MockProvider: no card data exists anywhere in the app.
 * A production build adds a StripeProvider or RazorpayProvider behind the same interface.
 */
export interface CheckoutRequest { userId: string; workspaceId: string; packageIds: string[]; amountCents: number; currency: string }
export interface CheckoutResult { ok: boolean; reference: string; message: string }

export interface PaymentProvider {
  readonly name: string;
  charge(req: CheckoutRequest): Promise<CheckoutResult>;
}

export class MockProvider implements PaymentProvider {
  readonly name = "mock";
  async charge(req: CheckoutRequest): Promise<CheckoutResult> {
    return { ok: true, reference: `demo_${Date.now().toString(36)}_${req.packageIds.join("-")}`, message: "No payment is taken in this demo." };
  }
}

export function getPaymentProvider(): PaymentProvider {
  return new MockProvider();
}

export const BUNDLE_SIZE = 3;
export const BUNDLE_DISCOUNT_PCT = 30;

/** Price for a checkout: any three packages together are 30% off. */
export function priceFor(prices: number[]): { subtotal: number; discount: number; total: number } {
  const subtotal = prices.reduce((a, b) => a + b, 0);
  const discount = prices.length === BUNDLE_SIZE ? Math.round((subtotal * BUNDLE_DISCOUNT_PCT) / 100) : 0;
  return { subtotal, discount, total: subtotal - discount };
}
