"use client";
import { Button, Card } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <main id="main" className="mx-auto max-w-lg px-4 py-12">
      <Card className="text-center">
        <h1 className="text-3xl">Something went wrong</h1>
        <p className="mt-3 text-muted">Please try again. If it keeps happening, reset the workspace from the owner console.</p>
        <div className="mt-6"><Button onClick={reset}>Try again</Button></div>
      </Card>
    </main>
  );
}
