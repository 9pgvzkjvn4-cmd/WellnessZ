import { z } from "zod";

/**
 * Request schemas. All are strict: unknown keys are rejected, so no API route can accept
 * advisor answers (condition or safety flag ids). The pathway route takes package ids only.
 */
const slug = z.string().regex(/^[a-z0-9-]{2,64}$/);
export const packageId = z.string().regex(/^P(10|[1-9])$/);

export const pathwaySchema = z.object({ workspace: slug, packageIds: z.array(packageId).min(1).max(10) }).strict();
export const consentSchema = z.object({ workspace: slug }).strict();
export const progressSchema = z
  .object({ workspace: slug, episode: slug, positionSec: z.number().min(0).max(36_000), durationSec: z.number().min(0).max(36_000) })
  .strict();
export const eventSchema = z
  .object({ workspace: slug, type: z.enum(["page", "play", "complete", "chapter"]), ref: z.string().max(160).regex(/^[\w\-/.:#]*$/) })
  .strict();
export const feedbackSchema = z
  .object({ workspace: slug, page: z.string().max(160), rating: z.number().int().min(1).max(5), text: z.string().max(2000) })
  .strict();
export const checkoutSchema = z.object({ workspace: slug, packageIds: z.array(packageId).min(1).max(3) }).strict();

export async function parseJson<T>(req: Request, schema: z.ZodType<T>): Promise<{ data: T } | { error: string }> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { error: "Invalid JSON" };
  }
  const r = schema.safeParse(body);
  if (!r.success) return { error: r.error.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`).join("; ") };
  return { data: r.data };
}
