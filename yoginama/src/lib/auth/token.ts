import crypto from "node:crypto";

/** Signed, stateless session token: base64url(JSON payload) + "." + HMAC-SHA256. */
export interface SessionPayload {
  uid: string;
  iat: number;
  exp: number;
}

export const SESSION_COOKIE = "yn_session";
export const SESSION_DAYS = 14;

function sign(data: string, secret: string) {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function createToken(uid: string, secret: string, now = Date.now()): string {
  const payload: SessionPayload = { uid, iat: now, exp: now + SESSION_DAYS * 86_400_000 };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data, secret)}`;
}

export function readToken(token: string | undefined, secret: string, now = Date.now()): SessionPayload | null {
  if (!token) return null;
  const [data, mac] = token.split(".");
  if (!data || !mac) return null;
  const expected = sign(data, secret);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(data, "base64url").toString()) as SessionPayload;
    if (typeof payload.uid !== "string" || payload.exp < now) return null;
    return payload;
  } catch {
    return null;
  }
}
