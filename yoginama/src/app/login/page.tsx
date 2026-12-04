import type { Metadata } from "next";
import { Brand } from "@/components/Chrome";
import { Card } from "@/components/ui";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return (
    <main id="main" className="mx-auto max-w-md px-4 py-10">
      <div className="mb-8 flex justify-center"><Brand /></div>
      <Card>
        <h1 className="mb-1 text-3xl">Sign in</h1>
        <p className="mb-5 text-muted">Use the email and password from your Yoginama demo, or open the private link you were sent.</p>
        <LoginForm next={next} />
      </Card>
      <p className="mt-6 text-center text-sm text-muted">Sandbox accounts use sample data. Never enter real health or payment details here.</p>
    </main>
  );
}
