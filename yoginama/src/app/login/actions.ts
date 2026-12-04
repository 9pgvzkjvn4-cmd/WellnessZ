"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db/client";
import { verifyPassword } from "@/lib/auth/password";
import { setSession } from "@/lib/auth/session";
import { rateLimit } from "@/lib/rateLimit";

export interface LoginState { error?: string }

function safeNext(next: unknown) {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/";
}

export async function login(_: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const limited = rateLimit(`login:${ip}:${email}`, Number(process.env.LOGIN_RATE_LIMIT || 8), 10 * 60_000);
  if (!limited.ok) return { error: `Too many attempts. Please wait ${Math.ceil(limited.retryAfterSec / 60)} minutes and try again.` };
  if (!email || !password) return { error: "Enter your email and password." };
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(user.passwordHash, password))) return { error: "That email and password do not match." };
  await setSession(user.id);
  redirect(safeNext(form.get("next")));
}
