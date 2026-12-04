# Yoginama Sandbox: one container serving the Next.js app with SQLite.
# The database lives on the "data" volume; media is mounted from ./media so new studio renders appear without a rebuild.
# If Docker Hub rate-limits you, build with: NODE_IMAGE=mirror.gcr.io/library/node:22-bookworm-slim make demo
ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate \
 && npx next build \
 && npx esbuild prisma/seed.ts scripts/reset.ts --bundle --platform=node --target=node22 --format=cjs \
      --external:@prisma/client --external:@node-rs/argon2 --outdir=dist --entry-names=[name] --out-extension:.js=.cjs \
 && rm -rf .next/standalone/media .next/standalone/seed .next/standalone/data

FROM base AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 \
    DATABASE_URL="file:/app/data/yoginama.db" MEDIA_DIR=/app/media SEED_DIR=/app/seed
# Prisma CLI for "db push" at start-up (schema changes are applied without migrations in the sandbox)
RUN npm install -g prisma@6.19.3 --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/node_modules/@node-rs ./node_modules/@node-rs
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma/schema.prisma ./prisma/schema.prisma
COPY --from=build /app/seed ./seed
COPY --from=build /app/media ./media-seed
COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh && mkdir -p /app/data /app/media
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 CMD curl -fs http://localhost:3000/api/health || exit 1
ENTRYPOINT ["/entrypoint.sh"]
CMD ["node", "server.js"]
