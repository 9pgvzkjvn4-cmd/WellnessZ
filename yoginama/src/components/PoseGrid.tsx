"use client";
import Link from "next/link";
import { useState } from "react";

export function PoseGrid({ slug, poses }: { slug: string; poses: { key: string; name: string; sanskrit: string; image: string }[] }) {
  const [q, setQ] = useState("");
  const s = q.trim().toLowerCase();
  const shown = poses.filter((p) => !s || p.name.toLowerCase().includes(s) || p.sanskrit.toLowerCase().includes(s) || p.key.includes(s));
  return (
    <div>
      <label htmlFor="pose-search" className="mb-1 block font-medium">Search poses</label>
      <input id="pose-search" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Try bridge, Balasana or twist" className="mb-5 min-h-11 w-full max-w-md rounded-full border border-line bg-surface px-4" />
      <p className="mb-3 text-sm text-muted" aria-live="polite">{shown.length} poses</p>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" data-testid="pose-grid">
        {shown.map((p) => (
          <li key={p.key}>
            <Link href={`/w/${slug}/poses/${p.key}`} className="block overflow-hidden rounded-2xl border border-line bg-surface no-underline hover:shadow">
              <img src={p.image} alt="" loading="lazy" className="aspect-[900/560] w-full object-cover" />
              <span className="block px-3 pt-2 font-medium">{p.name}</span>
              <span className="block px-3 pb-3 font-serif italic text-muted">{p.sanskrit}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
