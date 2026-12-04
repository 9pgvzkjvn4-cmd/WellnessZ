"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card } from "./ui";
import { postJson } from "./client";
import { useToast } from "./Toast";
import { accessibleBrand, contrast } from "@/lib/color";

const input = "min-h-11 w-full rounded-xl border border-line bg-bg px-3";

export function InviteForm({ slug }: { slug: string }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const toast = useToast();
  return (
    <Card>
      <h3 className="mb-2 text-xl">Invite a member</h3>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await postJson<{ url: string }>("/api/admin/invite", { workspace: slug, name, email });
          if (r.ok) { setLink(r.data.url); setName(""); setEmail(""); toast("Invite created; the email is in the demo outbox"); }
          else toast(r.data.error ?? "Could not invite");
        }}
      >
        <div><label htmlFor="inv-name" className="mb-1 block text-sm font-medium">Name</label><input id="inv-name" className={input} value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} /></div>
        <div><label htmlFor="inv-email" className="mb-1 block text-sm font-medium">Email</label><input id="inv-email" type="email" className={input} value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
        <Button type="submit">Create invite link</Button>
      </form>
      {link ? <p className="mt-3 break-all rounded-lg bg-bg p-2 text-sm" data-testid="invite-link">{link}</p> : null}
      <p className="mt-2 text-sm text-muted">Email is simulated in the sandbox. The message appears in the owner&apos;s outbox.</p>
    </Card>
  );
}

export function PackageToggles({ slug, packages, enabled }: { slug: string; packages: { id: string; name: string; isFree: boolean }[]; enabled: { id: string; included: boolean }[] }) {
  const [state, setState] = useState(() => Object.fromEntries(packages.map((p) => [p.id, { on: enabled.some((e) => e.id === p.id), included: enabled.find((e) => e.id === p.id)?.included ?? false }])));
  const router = useRouter();
  const toast = useToast();
  return (
    <Card>
      <p className="mb-3 text-sm text-muted">Choose which packages your members see. &quot;Included&quot; packages are unlocked for every member; others can be bought through the mock checkout. Foundations is always free.</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {packages.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-3 py-2">
            <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2">
              <input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={state[p.id].on || p.isFree} disabled={p.isFree} onChange={(e) => setState({ ...state, [p.id]: { ...state[p.id], on: e.target.checked } })} data-testid={`toggle-${p.id}`} />
              {p.name}
            </label>
            {!p.isFree ? (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={state[p.id].included} disabled={!state[p.id].on} onChange={(e) => setState({ ...state, [p.id]: { ...state[p.id], included: e.target.checked } })} />
                Included
              </label>
            ) : <span className="text-sm text-muted">Always free</span>}
          </li>
        ))}
      </ul>
      <Button
        className="mt-4"
        onClick={async () => {
          const list = Object.entries(state).filter(([, v]) => v.on).map(([id, v]) => ({ id, included: v.included }));
          const r = await postJson("/api/admin/packages", { workspace: slug, packages: list });
          if (r.ok) { toast("Packages updated"); router.refresh(); } else toast(r.data.error ?? "Could not save");
        }}
      >
        Save packages
      </Button>
    </Card>
  );
}

export function BrandingForm({ slug, initial }: { slug: string; initial: { name: string; brandColor: string; welcomeText: string; logoUrl: string } }) {
  const [v, setV] = useState(initial);
  const router = useRouter();
  const toast = useToast();
  const adjusted = accessibleBrand(v.brandColor);
  return (
    <Card>
      <form
        className="grid gap-4 md:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await postJson("/api/admin/branding", { workspace: slug, ...v });
          if (r.ok) { toast("Branding saved"); router.refresh(); } else toast(r.data.error ?? "Could not save");
        }}
      >
        <div><label htmlFor="b-name" className="mb-1 block text-sm font-medium">Workspace name</label><input id="b-name" className={input} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} required maxLength={80} /></div>
        <div>
          <label htmlFor="b-color" className="mb-1 block text-sm font-medium">Brand colour</label>
          <div className="flex items-center gap-3">
            <input id="b-color" type="color" value={v.brandColor} onChange={(e) => setV({ ...v, brandColor: e.target.value })} className="h-11 w-16 rounded-lg border border-line" />
            <span className="rounded-full px-4 py-2 text-white" style={{ background: adjusted }}>Sample button</span>
          </div>
          {adjusted !== v.brandColor.toLowerCase() ? (
            <p className="mt-1 text-sm text-muted">Darkened to {adjusted} for readable text (contrast {contrast(adjusted, "#ffffff").toFixed(1)}:1).</p>
          ) : null}
        </div>
        <div className="md:col-span-2"><label htmlFor="b-welcome" className="mb-1 block text-sm font-medium">Welcome text</label><textarea id="b-welcome" rows={3} className="w-full rounded-xl border border-line bg-bg p-3" value={v.welcomeText} onChange={(e) => setV({ ...v, welcomeText: e.target.value })} maxLength={400} /></div>
        <div className="md:col-span-2"><label htmlFor="b-logo" className="mb-1 block text-sm font-medium">Logo address (optional, path on this server such as /api/media/brand/logo.png)</label><input id="b-logo" className={input} value={v.logoUrl} onChange={(e) => setV({ ...v, logoUrl: e.target.value })} /></div>
        <div><Button type="submit">Save branding</Button></div>
      </form>
    </Card>
  );
}
