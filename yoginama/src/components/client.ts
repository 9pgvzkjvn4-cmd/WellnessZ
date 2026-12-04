"use client";

export async function postJson<T = unknown>(url: string, body: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  let data: T & { error?: string };
  try {
    data = await res.json();
  } catch {
    data = {} as T & { error?: string };
  }
  return { ok: res.ok, data };
}

export function track(workspace: string, type: "page" | "play" | "complete" | "chapter", ref: string) {
  const safe = ref.replace(/[^\w\-/.:#]/g, "").slice(0, 160);
  fetch("/api/events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ workspace, type, ref: safe }),
    keepalive: true,
  }).catch(() => {});
}
