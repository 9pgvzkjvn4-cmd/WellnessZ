"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Badge, Button } from "./ui";
import { postJson } from "./client";
import { useToast } from "./Toast";

const input = "min-h-11 w-full rounded-xl border border-line bg-bg px-3";

function CopyButton({ text }: { text: string }) {
  const toast = useToast();
  return (
    <button
      className="min-h-11 rounded-full border border-line px-3 text-sm hover:bg-bg"
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); toast("Link copied"); } catch { toast(text); }
      }}
    >
      Copy link
    </button>
  );
}

export function WorkspaceActions({ id, name, links }: { id: string; name: string; links: { url: string; label: string; role: string; uses: number; expires: string; expired: boolean }[] }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState(14);
  return (
    <div className="mt-4 space-y-3 border-t border-line pt-3">
      <ul className="space-y-2">
        {links.map((l) => (
          <li key={l.url} className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone={l.role === "admin" ? "brand" : "neutral"}>{l.role}</Badge>
            <code className="break-all" data-testid="demo-link">{l.url}</code>
            <span className="text-muted">{l.label} · used {l.uses}× · {l.expired ? "expired" : `until ${new Date(l.expires).toLocaleDateString("en-IN")}`}</span>
            <CopyButton text={l.url} />
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          disabled={busy}
          data-testid="reset-workspace"
          onClick={async () => {
            if (!confirm(`Reset ${name}? Sample members, progress and purchases go back to the seeded state. Feedback is kept.`)) return;
            setBusy(true);
            const r = await postJson(`/api/owner/workspaces/${id}/reset`, {});
            setBusy(false);
            toast(r.ok ? `${name} reset` : r.data.error ?? "Reset failed");
            router.refresh();
          }}
        >
          Reset workspace
        </Button>
        <Button
          variant="ghost"
          onClick={async () => {
            const r = await postJson<{ url: string }>("/api/owner/links", { workspaceId: id, role: "member", days: 14 });
            if (r.ok) { toast("New member link created"); router.refresh(); }
          }}
        >
          New member link
        </Button>
        <span className="flex items-center gap-2 text-sm">
          <label htmlFor={`exp-${id}`}>Extend by</label>
          <select id={`exp-${id}`} value={days} onChange={(e) => setDays(Number(e.target.value))} className="min-h-11 rounded-full border border-line bg-surface px-3">
            {[7, 14, 28, 60].map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
          <Button
            variant="ghost"
            onClick={async () => {
              const r = await postJson(`/api/owner/workspaces/${id}/expiry`, { days });
              if (r.ok) { toast("Expiry updated"); router.refresh(); }
            }}
          >
            Set expiry
          </Button>
        </span>
      </div>
    </div>
  );
}

export function ResetAll() {
  const router = useRouter();
  const toast = useToast();
  return (
    <Button
      variant="danger"
      onClick={async () => {
        if (!confirm("Reset every workspace to its seeded state?")) return;
        const r = await postJson("/api/owner/workspaces/all/reset", {});
        toast(r.ok ? "All workspaces reset" : "Reset failed");
        router.refresh();
      }}
    >
      Reset all workspaces
    </Button>
  );
}

export function CreateWorkspace({ packages }: { packages: { id: string; name: string; isFree: boolean }[] }) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("studio");
  const [color, setColor] = useState("#c4661a");
  const [chosen, setChosen] = useState<string[]>(["P1", "P2", "P3"]);
  const [result, setResult] = useState<{ memberLink: string; adminLink: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();
  return (
    <form
      className="grid gap-4 rounded-2xl border border-line bg-surface p-5 md:grid-cols-2"
      data-testid="create-workspace"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        const r = await postJson<{ memberLink: string; adminLink: string }>("/api/owner/workspaces", {
          name, kind, brandColor: color, packages: Array.from(new Set([...chosen, "P10"])), included: chosen.slice(0, 1).concat("P10"),
        });
        if (r.ok) { setResult(r.data); setName(""); router.refresh(); } else setError(r.data.error ?? "Could not create");
      }}
    >
      <div><label htmlFor="nw-name" className="mb-1 block font-medium">Client name</label><input id="nw-name" className={input} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={80} placeholder="e.g. Lotus Wellness Centre" /></div>
      <div>
        <label htmlFor="nw-kind" className="mb-1 block font-medium">Kind</label>
        <select id="nw-kind" className={input} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="studio">Yoga studio</option><option value="clinic">Clinic</option><option value="corporate">Corporate wellness</option><option value="individual">Individual</option>
        </select>
      </div>
      <div>
        <label htmlFor="nw-color" className="mb-1 block font-medium">Brand colour</label>
        <input id="nw-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="h-11 w-20 rounded-lg border border-line" />
      </div>
      <fieldset className="md:col-span-2">
        <legend className="mb-2 font-medium">Packages (the first ticked is unlocked for every member; Foundations is always free)</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {packages.filter((p) => !p.isFree).map((p) => (
            <label key={p.id} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3">
              <input type="checkbox" className="h-5 w-5 accent-[var(--brand)]" checked={chosen.includes(p.id)} onChange={(e) => setChosen(e.target.checked ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      {error ? <p role="alert" className="text-danger md:col-span-2">{error}</p> : null}
      <div className="md:col-span-2"><Button type="submit">Create workspace</Button></div>
      {result ? (
        <div className="rounded-xl bg-bg p-3 md:col-span-2" data-testid="created-links">
          <p className="font-medium">Ready. Share these links:</p>
          <p className="break-all text-sm">Client demo: <code>{result.memberLink}</code></p>
          <p className="break-all text-sm">Client admin: <code>{result.adminLink}</code></p>
        </div>
      ) : null}
    </form>
  );
}
