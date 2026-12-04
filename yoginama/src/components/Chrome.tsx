import Link from "next/link";
import { Mark } from "./ui";
import { SHORT_DISCLAIMER } from "@/lib/disclaimer";
import { config } from "@/lib/config";

export function DemoBanner() {
  return (
    <div data-testid="demo-banner" className="bg-maroon px-4 py-1.5 text-center text-sm font-medium text-bg" role="note">
      Demo environment · sample data only · no real payments · resets after each demo
    </div>
  );
}

export function Footer() {
  return (
    <footer className="mt-16 border-t border-line px-4 py-6 text-center text-sm text-muted">
      <p>{SHORT_DISCLAIMER} Stop if you feel pain, dizziness or breathlessness.</p>
      <p className="mt-1">{config.productName} Sandbox · <Link href="/legal" className="underline">Disclaimer and privacy</Link></p>
    </footer>
  );
}

export function Brand({ name, href = "/", logoUrl }: { name?: string; href?: string; logoUrl?: string | null }) {
  return (
    <Link href={href} className="flex items-center gap-2 no-underline">
      <Mark />
      <span className="font-serif text-2xl font-semibold text-maroon">{config.productName}</span>
      {name ? (
        <span className="flex items-center gap-2 border-l border-line pl-2 text-base text-ink">
          {logoUrl ? <img src={logoUrl} alt="" className="h-7 w-7 rounded" /> : null}
          {name}
        </span>
      ) : null}
    </Link>
  );
}
