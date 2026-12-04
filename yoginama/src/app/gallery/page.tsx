import { Brand } from "@/components/Chrome";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Badge, Button, ButtonLink, Card, EmptyState, PageTitle, ProgressBar } from "@/components/ui";
import { Tabs } from "@/components/Tabs";
import { GalleryInteractive } from "./GalleryInteractive";

export const metadata = { title: "Component gallery" };

const TOKENS = ["bg", "surface", "ink", "muted", "line", "saffron", "maroon"];

export default function Gallery() {
  return (
    <>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3"><Brand name="Component gallery" href="/gallery" /><ThemeToggle /></div>
      </header>
      <main id="main" className="mx-auto max-w-6xl space-y-8 px-4 py-8">
        <PageTitle title="Design system" sub="Tokens from the specification, in light and dark. Use the theme switch above." />
        <section>
          <h2 className="mb-3">Colour tokens</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {TOKENS.map((t) => (
              <div key={t} className="overflow-hidden rounded-xl border border-line">
                <div className="h-14" style={{ background: `var(--${t})` }} />
                <p className="p-2 text-sm">{t}</p>
              </div>
            ))}
          </div>
        </section>
        <section>
          <h2 className="mb-3">Type</h2>
          <h1>Heading in Cormorant Garamond</h1>
          <p className="font-serif text-2xl italic">Supta Matsyendrasana</p>
          <p>Body text in Mukta. Yoga supports health alongside medical care.</p>
        </section>
        <section>
          <h2 className="mb-3">Buttons and badges</h2>
          <div className="flex flex-wrap gap-3">
            <Button>Play episode</Button>
            <Button variant="secondary">Show my pathway</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Reset</Button>
            <ButtonLink href="/gallery">Link button</ButtonLink>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="ready">Ready</Badge><Badge tone="production">In production</Badge><Badge tone="keep">Keep</Badge>
            <Badge tone="modify">Modify</Badge><Badge tone="skip">Skip</Badge><Badge tone="free">Free</Badge><Badge>Neutral</Badge>
          </div>
        </section>
        <section className="grid gap-4 md:grid-cols-3">
          <Card><h3>Card</h3><p>Cards hold packages, poses and panels.</p><div className="mt-3"><ProgressBar value={60} label="Sample progress" /></div></Card>
          <EmptyState title="Empty state">Shown when there is nothing yet.</EmptyState>
          <Card><div className="skeleton h-6 w-2/3" /><div className="skeleton mt-3 h-4" /><div className="skeleton mt-2 h-4 w-5/6" /></Card>
        </section>
        <section>
          <h2 className="mb-3">Tabs, dialog and toast</h2>
          <Tabs tabs={[{ label: "First", content: <p>First tab content.</p> }, { label: "Second", content: <p>Second tab content.</p> }]} />
          <GalleryInteractive />
        </section>
      </main>
    </>
  );
}
