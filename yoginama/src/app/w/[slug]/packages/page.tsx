import { requireMember } from "@/lib/auth/session";
import { enabledPackages, entitlementSet } from "@/lib/queries";
import { PageTitle } from "@/components/ui";
import { PackageCard } from "@/components/PackageBits";

export const metadata = { title: "Packages" };

export default async function Packages({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { user, workspace } = await requireMember(slug);
  const [packages, owned] = await Promise.all([enabledPackages(workspace.id), entitlementSet(user.id, workspace.id)]);
  return (
    <div>
      <PageTitle title="Packages" sub={`Guided programmes ${workspace.name} offers. Each one supports health alongside medical care; none replaces it.`} />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {packages.map((p) => (
          <PackageCard key={p.id} slug={slug} p={p} owned={owned.has(p.id)} readyCount={p.episodes.filter((e) => e.status === "ready").length} />
        ))}
      </div>
    </div>
  );
}
