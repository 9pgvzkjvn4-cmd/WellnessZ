"use client";
import { useState } from "react";
import { Button } from "@/components/ui";
import { Dialog } from "@/components/Dialog";
import { useToast } from "@/components/Toast";

export function GalleryInteractive() {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  return (
    <div className="mt-4 flex flex-wrap gap-3">
      <Button variant="secondary" onClick={() => setOpen(true)}>Open dialog</Button>
      <Button variant="secondary" onClick={() => toast("Saved")}>Show toast</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Dialog">
        <p>Dialogs trap focus and close with Escape.</p>
      </Dialog>
    </div>
  );
}
