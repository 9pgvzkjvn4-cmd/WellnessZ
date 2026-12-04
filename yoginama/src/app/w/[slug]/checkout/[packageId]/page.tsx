import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth/session";
import { enabledPackages, entitlementSet } from "@/lib/queries";
import { Checkout } from "./Checkout";

export const metadata = { title: "Checkout (demo)" };

export default async function CheckoutPage({ params }: { params: Promise<{ slug: string; packageId: string }> }) {
  const { slug, packageId } = await params;
  const { user, workspace } = await requireMember(slug);
  const packages = await enabledPackages(workspace.id);
  const owned = await entitlementSet(user.id, workspace.id);
  const p = packages.find((x) => x.id === packageId);
  if (!p) notFound();
  const others = packages.filter((x) => !x.isFree && x.id !== p.id && !owned.has(x.id)).map((x) => ({ id: x.id, name: x.name, priceCents: x.priceCents }));
  return (
    <Checkout
      slug={slug}
      pkg={{ id: p.id, name: p.name, sanskrit: p.sanskrit, priceCents: p.priceCents, owned: owned.has(p.id) }}
      others={others}
    />
  );
}
