import { Brand } from "@/components/Chrome";
import { ButtonLink, Card } from "@/components/ui";

export default function NotFound() {
  return (
    <main id="main" className="mx-auto max-w-lg px-4 py-12">
      <div className="mb-8 flex justify-center"><Brand /></div>
      <Card className="text-center">
        <h1 className="text-3xl">Page not found</h1>
        <p className="mt-3 text-muted">This page does not exist, or it belongs to a workspace you are not part of.</p>
        <div className="mt-6"><ButtonLink href="/">Back to my home</ButtonLink></div>
      </Card>
    </main>
  );
}
