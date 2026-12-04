import { requestOrigin } from "@/lib/http";
import { NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/token";

export async function POST(req: Request) {
  const res = NextResponse.redirect(new URL("/login", requestOrigin(req)), 303);
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
