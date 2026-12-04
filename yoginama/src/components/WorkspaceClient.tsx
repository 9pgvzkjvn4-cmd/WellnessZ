"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";
import { Button } from "./ui";
import { postJson, track } from "./client";
import { useToast } from "./Toast";

/** Records a page event on each navigation. The path never contains health answers. */
export function PageTracker({ workspace }: { workspace: string }) {
  const path = usePathname();
  useEffect(() => {
    track(workspace, "page", path);
  }, [workspace, path]);
  return null;
}

export function NavLinks({ slug, isAdmin, isOwner }: { slug: string; isAdmin: boolean; isOwner: boolean }) {
  const path = usePathname();
  const items = [
    { href: `/w/${slug}`, label: "Home" },
    { href: `/w/${slug}/advisor`, label: "Pathway Advisor" },
    { href: `/w/${slug}/packages`, label: "Packages" },
    { href: `/w/${slug}/poses`, label: "Poses" },
    { href: `/w/${slug}/conditions`, label: "Conditions" },
    { href: `/w/${slug}/library`, label: "Free library" },
    ...(isAdmin ? [{ href: `/w/${slug}/admin`, label: "Admin" }] : []),
    ...(isOwner ? [{ href: `/owner`, label: "Owner" }] : []),
  ];
  return (
    <nav aria-label="Main" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
      {items.map((i) => {
        const active = i.href === `/w/${slug}` ? path === i.href : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={`flex min-h-11 shrink-0 items-center rounded-full px-3.5 no-underline ${active ? "bg-brand text-brand-ink" : "text-ink hover:bg-surface"}`}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function FeedbackButton({ workspace }: { workspace: string }) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const path = usePathname();
  const toast = useToast();
  const submit = async () => {
    setBusy(true);
    const r = await postJson("/api/feedback", { workspace, page: path, rating, text });
    setBusy(false);
    if (r.ok) {
      setOpen(false);
      setText("");
      toast("Thank you for your feedback");
    } else toast(r.data.error ?? "Could not send feedback");
  };
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="fixed bottom-4 right-4 z-40 min-h-11 rounded-full border border-line bg-surface px-4 font-medium shadow-lg hover:bg-bg"
      >
        Feedback
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="How is this demo?">
        <fieldset className="mb-4">
          <legend className="mb-2 font-medium">Your rating</legend>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <label key={n} className={`flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border ${rating === n ? "border-brand bg-brand text-brand-ink" : "border-line"}`}>
                <input type="radio" name="rating" value={n} checked={rating === n} onChange={() => setRating(n)} className="sr-only" />
                {n}
              </label>
            ))}
          </div>
        </fieldset>
        <label htmlFor="fb-text" className="mb-1 block font-medium">Comment (optional)</label>
        <textarea id="fb-text" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={2000} className="mb-4 w-full rounded-xl border border-line bg-bg p-3" placeholder="What did you like? What would you change?" />
        <p className="mb-4 text-sm text-muted">Please do not include health details.</p>
        <Button onClick={submit} disabled={busy}>Send feedback</Button>
      </Dialog>
    </>
  );
}
