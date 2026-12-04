"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { runAdvisor, type AdvisorData, type Experience } from "@/lib/advisor";
import { Badge, Button, ButtonLink, Card } from "./ui";
import { postJson } from "./client";
import { useToast } from "./Toast";

interface Practice { id: string; name: string; videos: { youtubeId: string; title: string; channel: string | null }[] }

const ACTION_LABEL = { keep: "Keep", modify: "Modify", skip: "Skip" } as const;
const ACTION_TONE = { keep: "keep", modify: "modify", skip: "skip" } as const;

/**
 * The advisor form and result. Everything here runs in the browser; the only network call
 * is the optional "save my package list", which sends package ids and nothing else.
 */
export function AdvisorForm({ slug, workspaceName, data, enabled, practices, poses }: {
  slug: string; workspaceName: string; data: AdvisorData; enabled: string[]; practices: Practice[]; poses: Record<string, string>;
}) {
  const [conditions, setConditions] = useState<string[]>([]);
  const [flags, setFlags] = useState<string[]>([]);
  const [experience, setExperience] = useState<Experience>("new");
  const [main, setMain] = useState<string | null>(null);
  const [cleared, setCleared] = useState(false);
  const [saved, setSaved] = useState(false);
  const toast = useToast();

  const result = useMemo(() => runAdvisor(data, { conditions, flags, experience, main, cleared }), [data, conditions, flags, experience, main, cleared]);
  const pkgName = (id: string) => data.packages.find((p) => p.id === id)?.name ?? id;
  const groups = Array.from(new Set(data.conditions.map((c) => c.group)));

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => {
    setSaved(false);
    if (list.includes(id)) set(list.filter((x) => x !== id));
    else set([...list, id]);
  };
  const toggleFlag = (id: string) => {
    toggle(flags, setFlags, id);
    setCleared(false);
  };

  const videos = result.libraryPractices
    .map((id) => practices.find((p) => p.id === id))
    .filter((p): p is Practice => Boolean(p));

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <form className="space-y-6" onSubmit={(e) => e.preventDefault()} aria-label="Pathway Advisor questions">
        <Card>
          <h2 className="mb-1 text-2xl">1. What would you like support with?</h2>
          <p className="mb-4 text-sm text-muted">Tick in order of importance. The first one is your main focus.</p>
          {groups.map((g) => (
            <fieldset key={g} className="mb-4">
              <legend className="mb-2 font-semibold">{g}</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {data.conditions.filter((c) => c.group === g).map((c) => {
                  const order = conditions.indexOf(c.id);
                  return (
                    <label key={c.id} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${order >= 0 ? "border-brand bg-bg" : "border-line"}`}>
                      <input type="checkbox" checked={order >= 0} onChange={() => toggle(conditions, setConditions, c.id)} className="h-5 w-5 shrink-0 accent-[var(--brand)]" />
                      <span className="flex-1">{c.label}</span>
                      {order >= 0 ? <Badge tone="brand">{order + 1}</Badge> : null}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </Card>
        <Card>
          <h2 className="mb-1 text-2xl">2. Safety questions</h2>
          <p className="mb-4 text-sm text-muted">Tick anything that applies to you now.</p>
          <div className="grid gap-2">
            {data.flags.map((f) => (
              <label key={f.id} className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2 ${flags.includes(f.id) ? "border-brand bg-bg" : "border-line"}`}>
                <input type="checkbox" checked={flags.includes(f.id)} onChange={() => toggleFlag(f.id)} className="h-5 w-5 shrink-0 accent-[var(--brand)]" />
                <span>{f.label}</span>
              </label>
            ))}
          </div>
        </Card>
        <Card>
          <fieldset>
            <legend className="mb-3 font-serif text-2xl font-semibold text-maroon">3. Your yoga experience</legend>
            <div className="flex flex-wrap gap-2">
              {(["new", "some", "regular"] as const).map((x) => (
                <label key={x} className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-full border px-4 ${experience === x ? "border-brand bg-brand text-brand-ink" : "border-line"}`}>
                  <input type="radio" name="experience" value={x} checked={experience === x} onChange={() => setExperience(x)} className="sr-only" />
                  {x === "new" ? "New to yoga" : x === "some" ? "Some experience" : "Practise regularly"}
                </label>
              ))}
            </div>
          </fieldset>
        </Card>
      </form>

      <section aria-labelledby="result-h" aria-live="polite" className="min-w-0">
        <h2 id="result-h" className="mb-3">Your pathway</h2>
        {result.stopFlags.length ? (
          <Card className="mb-4 border-2 border-danger" data-testid="stop-alert">
            <h3 className="text-2xl text-danger">See a doctor first</h3>
            <ul className="mt-2 list-disc space-y-1 pl-5">{result.stopFlags.map((f) => <li key={f.id}>{f.message}</li>)}</ul>
            {!cleared ? (
              <Button className="mt-4" variant="secondary" onClick={() => setCleared(true)}>A doctor has cleared me</Button>
            ) : <p className="mt-3 text-sm">You confirmed a doctor has cleared you. Practise gently and stop if symptoms return.</p>}
          </Card>
        ) : null}

        {result.blocked ? (
          <p className="text-muted" data-testid="plan-hidden">Your plan is hidden until a doctor has cleared you.</p>
        ) : (
          <div className="space-y-5" data-testid="pathway-result">
            {result.clearFlags.map((f) => (
              <Card key={f.id} className="border-2 border-warn" data-testid={`clear-${f.id}`}>
                <p><strong>Check with your doctor:</strong> {f.message}</p>
              </Card>
            ))}

            <Card>
              <h3 className="mb-2 text-2xl">Recommended packages</h3>
              <ol className="space-y-2" data-testid="recommended">
                {result.packages.map((id, i) => (
                  <li key={id} className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand">{i + 1}</Badge>
                    {enabled.includes(id) ? (
                      <Link href={`/w/${slug}/packages/${id}`} className="font-serif text-xl font-semibold text-maroon underline">{pkgName(id)}</Link>
                    ) : (
                      <span className="font-serif text-xl font-semibold text-maroon">{pkgName(id)}</span>
                    )}
                    {!enabled.includes(id) ? <span className="text-sm text-muted">(ask {workspaceName} about this package)</span> : null}
                  </li>
                ))}
              </ol>
              <Button
                className="mt-4"
                disabled={saved}
                onClick={async () => {
                  const r = await postJson("/api/pathway", { workspace: slug, packageIds: result.packages });
                  if (r.ok) { setSaved(true); toast("Package list saved to your home page"); }
                  else toast(r.data.error ?? "Could not save");
                }}
              >
                {saved ? "Saved to my home page" : "Save package list to my home page"}
              </Button>
              <p className="mt-2 text-sm text-muted">Only the package names are saved. Your answers are not.</p>
            </Card>

            <Card>
              <h3 className="mb-2 text-2xl">Your plan</h3>
              <ol className="space-y-2">
                {result.plan.map((ph) => (
                  <li key={ph.title + ph.weeks} className="rounded-xl bg-bg p-3">
                    <p className="text-sm text-muted">{ph.weeks}</p>
                    <p className="font-medium">{ph.title}</p>
                    <p className="text-sm">{ph.detail}</p>
                  </li>
                ))}
              </ol>
            </Card>

            {result.main ? (
              <Card>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-2xl">Timed sequence: {result.main.label}</h3>
                  {conditions.length > 1 ? (
                    <label className="text-sm">
                      Main focus{" "}
                      <select value={result.main.id} onChange={(e) => setMain(e.target.value)} className="min-h-11 rounded-full border border-line bg-surface px-3">
                        {conditions.map((id) => <option key={id} value={id}>{data.conditions.find((c) => c.id === id)?.label}</option>)}
                      </select>
                    </label>
                  ) : null}
                </div>
                <p className="mb-3 text-sm text-muted">
                  {result.main.steps.reduce((a, s) => a + s.minutes, 0)} minutes · Evidence: {result.main.evidenceNote} (approximate)
                </p>
                <ol className="space-y-2" data-testid="sequence">
                  {result.steps.map((s, i) => (
                    <li key={i} className="flex gap-3 rounded-xl border border-line p-2" data-action={s.action}>
                      {s.poseKey && poses[s.poseKey] ? <img src={poses[s.poseKey]} alt="" className="h-16 w-24 shrink-0 rounded-lg object-cover" /> : <div className="h-16 w-24 shrink-0 rounded-lg bg-bg" />}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={ACTION_TONE[s.action]}>{ACTION_LABEL[s.action]}</Badge>
                          <span className="font-medium">{s.label}</span>
                          <span className="text-sm text-muted">{s.minutes} min</span>
                        </div>
                        {s.why.length ? <p className="mt-1 text-sm">{s.why.join(". ")}.</p> : null}
                      </div>
                    </li>
                  ))}
                </ol>
              </Card>
            ) : null}

            {result.avoid.length || result.flagNotes.length ? (
              <Card>
                <h3 className="mb-2 text-2xl">Things to avoid</h3>
                {result.avoid.map((a) => (
                  <div key={a.conditionId} className="mb-3">
                    <p className="font-medium">{a.label}</p>
                    <ul className="list-disc pl-5">{a.items.map((x) => <li key={x}>{x}</li>)}</ul>
                    {a.refer ? <p className="mt-1 text-sm"><strong>See a doctor:</strong> {a.refer}</p> : null}
                    {a.note ? <p className="mt-1 rounded-lg bg-bg p-2 text-sm"><strong>Important:</strong> {a.note}</p> : null}
                  </div>
                ))}
                {result.flagNotes.map((f) => <p key={f.flagId} className="text-sm"><strong>{f.label}:</strong> {f.message}</p>)}
              </Card>
            ) : null}

            {videos.length ? (
              <Card>
                <h3 className="mb-2 text-2xl">Matching free videos</h3>
                <ul className="space-y-1">
                  {videos.flatMap((p) => p.videos.map((v) => (
                    <li key={v.youtubeId}>
                      <a className="underline" href={`https://www.youtube.com/watch?v=${v.youtubeId}`} target="_blank" rel="noopener noreferrer">{v.title}</a>
                      <span className="text-sm text-muted"> · {v.channel ?? "YouTube"} · opens YouTube</span>
                    </li>
                  )))}
                </ul>
                <ButtonLink className="mt-3" variant="secondary" href={`/w/${slug}/library`}>Open the free library</ButtonLink>
              </Card>
            ) : null}
          </div>
        )}
      </section>
    </div>
  );
}
