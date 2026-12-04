"use client";
import { useState } from "react";
import { Badge, Card } from "./ui";

interface Video { youtubeId: string; title: string; channel: string | null; checked: boolean; note: string | null }
interface Practice { id: string; group: string; name: string; sanskrit: string | null; videos: Video[] }

/**
 * Thumbnail availability check runs in the browser: YouTube serves a 120×90 placeholder for a
 * missing or removed video, so a thumbnail of that size marks the video "May be unavailable".
 */
function Thumb({ v, onUnavailable }: { v: Video; onUnavailable: () => void }) {
  return (
    <img
      src={`https://i.ytimg.com/vi/${v.youtubeId}/mqdefault.jpg`}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      className="aspect-video w-full rounded-lg bg-line object-cover"
      onLoad={(e) => { if (e.currentTarget.naturalWidth === 120) onUnavailable(); }}
      onError={onUnavailable}
    />
  );
}

export function Library({ practices, groups }: { practices: Practice[]; groups: Record<string, string> }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState<string | null>(null);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const s = q.trim().toLowerCase();
  const shown = practices.filter(
    (p) =>
      (!group || p.group === group) &&
      (!s || [p.name, p.sanskrit ?? "", ...p.videos.flatMap((v) => [v.title, v.channel ?? ""])].some((t) => t.toLowerCase().includes(s))),
  );
  const count = shown.reduce((a, p) => a + p.videos.length, 0);
  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <div className="w-full max-w-md">
          <label htmlFor="lib-search" className="mb-1 block font-medium">Search the library</label>
          <input id="lib-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Try sleep, back or Bhramari" className="min-h-11 w-full rounded-full border border-line bg-surface px-4" />
        </div>
        <div role="group" aria-label="Filter by group" className="flex flex-wrap gap-2">
          {[null, ...Object.keys(groups)].map((g) => (
            <button key={g ?? "all"} onClick={() => setGroup(g)} aria-pressed={group === g} className={`min-h-11 rounded-full border px-4 ${group === g ? "border-brand bg-brand text-brand-ink" : "border-line bg-surface"}`}>
              {g ? groups[g] : "All"}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-4 text-sm text-muted" aria-live="polite" data-testid="library-count">{shown.length} practices · {count} videos</p>
      <div className="grid gap-5 md:grid-cols-2" data-testid="library-cards">
        {shown.map((p) => (
          <Card key={p.id} data-testid="library-card">
            <p className="text-sm text-muted">{groups[p.group]}</p>
            <h2 className="text-2xl">{p.name}</h2>
            {p.sanskrit ? <p className="font-serif text-lg italic text-muted">{p.sanskrit}</p> : null}
            <ul className="mt-3 grid gap-4 sm:grid-cols-2">
              {p.videos.map((v) => (
                <li key={v.youtubeId} data-testid="library-video">
                  <a href={`https://www.youtube.com/watch?v=${v.youtubeId}`} target="_blank" rel="noopener noreferrer" className="block no-underline">
                    <Thumb v={v} onUnavailable={() => setGone((x) => new Set(x).add(v.youtubeId))} />
                    <span className="mt-2 block font-medium leading-snug">{v.title}</span>
                    <span className="sr-only"> (opens YouTube in a new tab)</span>
                  </a>
                  <p className="text-sm text-muted">{v.channel ?? "Channel not recorded"}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {gone.has(v.youtubeId) ? <Badge tone="skip">May be unavailable</Badge> : v.checked ? <Badge tone="ready">Checked</Badge> : <Badge>Found in search</Badge>}
                  </div>
                  {v.note ? <p className="mt-1 text-sm"><strong>Note:</strong> {v.note}</p> : null}
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted">Credit belongs to each channel. Videos are linked, never embedded or downloaded.</p>
    </div>
  );
}
