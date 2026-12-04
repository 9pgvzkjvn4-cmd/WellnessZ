/**
 * The origin the visitor actually used. Behind Docker or a reverse proxy, req.url carries the bind
 * address (for example 0.0.0.0:3000), which would send the browser to another host and lose the cookie.
 */
export function requestOrigin(req: Request): string {
  const h = req.headers;
  const host = h.get("x-forwarded-host")?.split(",")[0].trim() || h.get("host");
  const proto = h.get("x-forwarded-proto")?.split(",")[0].trim() || new URL(req.url).protocol.replace(":", "");
  return host ? `${proto}://${host}` : new URL(req.url).origin;
}
