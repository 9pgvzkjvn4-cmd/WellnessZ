import path from "node:path";

/** One place for sandbox defaults (specification section 11). */
export const config = {
  productName: process.env.PRODUCT_NAME || "Yoginama",
  demoLinkDays: Number(process.env.DEMO_LINK_DAYS || 14),
  consentVersion: "2026-12",
  samplePassword: process.env.DEMO_PASSWORD || "yoginama-demo",
  ownerEmail: process.env.OWNER_EMAIL || "owner@yoginama.demo",
  ownerPassword: process.env.OWNER_PASSWORD || "yoginama-owner",
  sessionSecret: process.env.SESSION_SECRET || "dev-only-secret-change-me-in-env-file-0123456789",
  mediaDir: path.resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR || path.join(process.cwd(), "media")),
  seedDir: path.resolve(/*turbopackIgnore: true*/ process.env.SEED_DIR || path.join(process.cwd(), "seed")),
  baseUrl: process.env.PUBLIC_BASE_URL || "http://localhost:3000",
};
