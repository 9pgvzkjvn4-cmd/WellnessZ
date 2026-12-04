"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button, ButtonLink, Card, formatINR } from "@/components/ui";
import { postJson } from "@/components/client";
import { priceFor } from "@/lib/payments";

interface P { id: string; name: string; priceCents: number }

export function Checkout({ slug, pkg, others }: { slug: string; pkg: P & { sanskrit: string; owned: boolean }; others: P[] }) {
  const [bundle, setBundle] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  const chosen = [pkg, ...others.filter((o) => bundle.includes(o.id))];
  const price = priceFor(chosen.map((c) => c.priceCents));
  const canBuy = chosen.length === 1 || chosen.length === 3;

  if (pkg.owned && !done) {
    return (
      <Card className="mx-auto max-w-xl text-center">
        <h1 className="text-3xl">{pkg.name} is already unlocked</h1>
        <div className="mt-4"><ButtonLink href={`/w/${slug}/packages/${pkg.id}`}>Go to the package</ButtonLink></div>
      </Card>
    );
  }
  if (done) {
    return (
      <Card className="mx-auto max-w-xl text-center" data-testid="checkout-success">
        <Badge tone="ready">Demo purchase complete</Badge>
        <h1 className="mt-3 text-3xl">{chosen.map((c) => c.name).join(", ")} unlocked</h1>
        <p className="mt-2 text-muted">No payment was taken. Reference {done}.</p>
        <div className="mt-5"><ButtonLink href={`/w/${slug}/packages/${pkg.id}`}>Start {pkg.name}</ButtonLink></div>
      </Card>
    );
  }
  return (
    <div className="mx-auto max-w-2xl">
      <h1>Checkout</h1>
      <p className="mt-1 text-muted">This is a demo. No payment is taken and no card details are ever requested.</p>
      <Card className="mt-6">
        <div className="flex items-baseline justify-between gap-4">
          <div>
            <h2 className="text-2xl">{pkg.name}</h2>
            <p className="font-serif italic text-muted">{pkg.sanskrit}</p>
          </div>
          <p className="text-xl">{formatINR(pkg.priceCents)}</p>
        </div>
        {others.length >= 2 ? (
          <fieldset className="mt-5 border-t border-line pt-4">
            <legend className="font-medium">Make it a bundle: any three packages, 30% off</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {others.map((o) => {
                const on = bundle.includes(o.id);
                return (
                  <label key={o.id} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 ${on ? "border-brand" : "border-line"}`}>
                    <input
                      type="checkbox"
                      checked={on}
                      disabled={!on && bundle.length >= 2}
                      onChange={() => setBundle(on ? bundle.filter((x) => x !== o.id) : [...bundle, o.id])}
                      className="h-5 w-5 accent-[var(--brand)]"
                    />
                    <span className="flex-1">{o.name}</span>
                    <span className="text-sm text-muted">{formatINR(o.priceCents)}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ) : null}
        <dl className="mt-5 space-y-1 border-t border-line pt-4">
          <div className="flex justify-between"><dt>Subtotal</dt><dd>{formatINR(price.subtotal)}</dd></div>
          {price.discount ? <div className="flex justify-between text-ok"><dt>Bundle discount (30%)</dt><dd>−{formatINR(price.discount)}</dd></div> : null}
          <div className="flex justify-between text-lg font-semibold"><dt>Total (sample price)</dt><dd>{formatINR(price.total)}</dd></div>
        </dl>
        {!canBuy ? <p className="mt-3 text-warn">Choose one more package to complete the bundle of three, or clear your choices.</p> : null}
        {error ? <p role="alert" className="mt-3 text-danger">{error}</p> : null}
        <p className="mt-5 rounded-xl bg-bg p-3 text-center font-medium" data-testid="no-payment-note">No payment is taken in this demo.</p>
        <Button
          className="mt-4 w-full"
          disabled={!canBuy || busy}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const r = await postJson<{ reference: string }>("/api/checkout/mock", { workspace: slug, packageIds: chosen.map((c) => c.id) });
            setBusy(false);
            if (r.ok) {
              setDone(r.data.reference);
              router.refresh();
            } else setError(r.data.error ?? "Checkout failed");
          }}
        >
          Complete demo purchase
        </Button>
      </Card>
    </div>
  );
}
