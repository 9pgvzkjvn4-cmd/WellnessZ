import { z } from "zod";
import { packageId } from "./validation";

const slug = z.string().regex(/^[a-z0-9-]{2,64}$/);
export const inviteSchema = z.object({ workspace: slug, name: z.string().trim().min(1).max(80), email: z.string().email().max(120) }).strict();
export const packagesSchema = z.object({ workspace: slug, packages: z.array(z.object({ id: packageId, included: z.boolean() }).strict()).max(10) }).strict();
export const brandingSchema = z
  .object({
    workspace: slug,
    name: z.string().trim().min(1).max(80),
    brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    welcomeText: z.string().max(400),
    logoUrl: z.string().max(300).regex(/^(\/[\w\-./]*)?$/, "Use a path on this server, such as /api/media/brand/logo.png"),
  })
  .strict();
export const createWorkspaceSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    kind: z.enum(["studio", "clinic", "corporate", "individual"]),
    brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    packages: z.array(packageId).min(1).max(10),
    included: z.array(packageId).max(10).default([]),
    welcomeText: z.string().max(400).optional(),
    expiresInDays: z.number().int().min(1).max(365).default(28),
  })
  .strict();
export const linkSchema = z.object({ workspaceId: z.string().min(5).max(40), role: z.enum(["member", "admin"]), days: z.number().int().min(1).max(90).default(14), label: z.string().max(60).optional() }).strict();
export const expirySchema = z.object({ days: z.number().int().min(1).max(365) }).strict();
