import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/client";
import { apiMember, bad } from "@/lib/auth/api";
import { checkoutSchema, parseJson } from "@/lib/validation";
import { getPaymentProvider, priceFor } from "@/lib/payments";

/** Mock checkout: creates entitlements. No payment details are accepted or stored. */
export async function POST(req: Request) {
  const p = await parseJson(req, checkoutSchema);
  if ("error" in p) return bad(p.error);
  const m = await apiMember(p.data.workspace);
  if ("error" in m) return m.error;
  const ids = Array.from(new Set(p.data.packageIds));
  if (ids.length === 2) return bad("Choose one package, or three for the bundle");
  const enabled = await prisma.workspacePackage.findMany({ where: { workspaceId: m.workspace.id, packageId: { in: ids } }, include: { package: true } });
  if (enabled.length !== ids.length) return bad("Package not offered in this workspace", 404);
  const { total } = priceFor(enabled.map((e) => e.package.priceCents));
  const result = await getPaymentProvider().charge({ userId: m.user.id, workspaceId: m.workspace.id, packageIds: ids, amountCents: total, currency: m.workspace.currency });
  if (!result.ok) return bad(result.message, 402);
  for (const packageId of ids) {
    await prisma.entitlement.upsert({
      where: { userId_workspaceId_packageId: { userId: m.user.id, workspaceId: m.workspace.id, packageId } },
      create: { userId: m.user.id, workspaceId: m.workspace.id, packageId, source: "mock_purchase" },
      update: {},
    });
  }
  await prisma.event.create({ data: { workspaceId: m.workspace.id, userId: m.user.id, type: "purchase", ref: ids.join(",") } });
  return NextResponse.json({ ok: true, reference: result.reference, message: result.message });
}
