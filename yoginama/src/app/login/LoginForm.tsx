"use client";
import { useActionState } from "react";
import { login, type LoginState } from "./actions";
import { Button } from "@/components/ui";

export function LoginForm({ next }: { next?: string }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="next" value={next ?? "/"} />
      <div>
        <label htmlFor="email" className="mb-1 block font-medium">Email</label>
        <input id="email" name="email" type="email" autoComplete="username" required className="min-h-11 w-full rounded-xl border border-line bg-bg px-3" />
      </div>
      <div>
        <label htmlFor="password" className="mb-1 block font-medium">Password</label>
        <input id="password" name="password" type="password" autoComplete="current-password" required className="min-h-11 w-full rounded-xl border border-line bg-bg px-3" />
      </div>
      {state.error ? <p role="alert" className="text-danger">{state.error}</p> : null}
      <Button type="submit" disabled={pending} className="w-full">{pending ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
