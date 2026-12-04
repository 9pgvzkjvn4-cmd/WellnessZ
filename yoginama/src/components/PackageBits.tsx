import Link from "next/link";
import { Badge, Card, formatINR } from "./ui";

export function PackageCard({
  slug, p, owned, readyCount,
}: {
  slug: string;
  p: { id: string; name: string; sanskrit: string; summary: string; audience: string; isFree: boolean; priceCents: number; episodes: unknown[] };
  owned: boolean;
  readyCount: number;
}) {
  return (
    <Card className="flex h-full flex-col" data-testid={`package-card-${p.id}`}>
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <Badge>{p.id}</Badge>
        {p.isFree ? <Badge tone="free">Free with every package</Badge> : owned ? <Badge tone="ready">Unlocked</Badge> : <Badge>{formatINR(p.priceCents)} sample price</Badge>}
      </div>
      <h2 className="text-2xl"><Link href={`/w/${slug}/packages/${p.id}`}>{p.name}</Link></h2>
      <p className="font-serif text-lg italic text-muted">{p.sanskrit}</p>
      <p className="mt-2 flex-1">{p.summary}</p>
      <p className="mt-3 text-sm text-muted">For: {p.audience}</p>
      <p className="text-sm text-muted">{p.episodes.length} episodes · {readyCount} ready to play</p>
    </Card>
  );
}
