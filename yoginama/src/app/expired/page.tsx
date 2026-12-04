import { Brand } from "@/components/Chrome";
import { ButtonLink, Card } from "@/components/ui";

export const metadata = { title: "Link expired" };

export default async function Expired({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const { reason } = await searchParams;
  return (
    <main id="main" className="mx-auto max-w-lg px-4 py-12">
      <div className="mb-8 flex justify-center"><Brand /></div>
      <Card className="text-center">
        <h1 className="text-3xl">{reason === "missing" ? "This link is not valid" : "This demo link has expired"}</h1>
        <p className="mt-3 text-muted">Demo links last 14 days. Ask your Yoginama contact for a fresh link, or sign in if you have an account.</p>
        <div className="mt-6"><ButtonLink href="/login">Go to sign in</ButtonLink></div>
      </Card>
    </main>
  );
}
