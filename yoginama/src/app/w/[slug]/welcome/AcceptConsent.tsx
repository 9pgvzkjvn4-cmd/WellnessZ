"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";
import { postJson } from "@/components/client";

export function AcceptConsent({ slug }: { slug: string }) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <div className="mt-6 space-y-4">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1 h-6 w-6 accent-[var(--brand)]" />
        <span>I have read the disclaimer. I will check with my doctor where it applies to me, and I will stop if I feel pain, dizziness or breathlessness.</span>
      </label>
      <Button
        disabled={!checked || busy}
        onClick={async () => {
          setBusy(true);
          const r = await postJson("/api/consent", { workspace: slug });
          if (r.ok) router.replace(`/w/${slug}`);
          else setBusy(false);
        }}
      >
        I agree, continue
      </Button>
    </div>
  );
}
