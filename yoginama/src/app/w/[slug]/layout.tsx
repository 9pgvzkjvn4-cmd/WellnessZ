import type { CSSProperties, ReactNode } from "react";
import { requireMember } from "@/lib/auth/session";
import { accessibleBrand } from "@/lib/color";
import { Brand } from "@/components/Chrome";
import { ThemeToggle } from "@/components/ThemeToggle";
import { FeedbackButton, NavLinks, PageTracker } from "@/components/WorkspaceClient";

export default async function WorkspaceLayout({ children, params }: { children: ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { user, workspace, isAdmin } = await requireMember(slug, { skipConsent: true });
  const style = { "--brand": accessibleBrand(workspace.brandColor) } as CSSProperties;
  return (
    <div style={style} data-workspace={workspace.slug}>
      <header className="border-b border-line bg-bg/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pt-3">
          <Brand name={workspace.name} href={`/w/${slug}`} logoUrl={workspace.logoUrl} />
          <div className="flex items-center gap-1 text-sm">
            <span className="hidden text-muted sm:inline">{user.name}</span>
            <ThemeToggle />
            <form action="/logout" method="post">
              <button className="min-h-11 rounded-full px-3 text-muted hover:bg-surface">Sign out</button>
            </form>
          </div>
        </div>
        <div className="mx-auto max-w-6xl px-4 py-2">
          <NavLinks slug={slug} isAdmin={isAdmin} isOwner={user.isOwner} />
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 pb-24 pt-8">{children}</main>
      <PageTracker workspace={slug} />
      <FeedbackButton workspace={slug} />
    </div>
  );
}
