# ==============================================================================
# Single-container image for Coolify: website + API + scheduled jobs
#
# Builds the static Next.js export and the NestJS API from source, then serves
# both from one Node process (main.ts mounts public/client and /uploads).
# Video stays on LiveKit Cloud, so this container never carries media traffic.
#
# backend/Dockerfile, frontend/Dockerfile and docker-compose.yml remain intact;
# this root Dockerfile targets single-app Coolify deployments. See DEPLOY-COOLIFY.md.
# ==============================================================================

# --- Frontend: static export (matches scripts/sync-client.sh) ---
FROM node:20-alpine AS web
WORKDIR /web
RUN apk add --no-cache libc6-compat
COPY frontend/package.json frontend/package-lock.json ./
# Ensure Tailwind, PostCSS, and TypeScript install even if Coolify injects NODE_ENV=production at build time
RUN npm ci --include=dev
COPY frontend/ ./
# NEXT_PUBLIC_* values are baked into the static export at build time.
# Leave NEXT_PUBLIC_API_URL unset so the site calls its own same-origin /api/v1.
ARG NEXT_PUBLIC_SITE_URL=https://paramdarshan.com
ARG NEXT_PUBLIC_BOOKINGS_ENABLED=false
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_BOOKINGS_ENABLED=$NEXT_PUBLIC_BOOKINGS_ENABLED \
    BUILD_STANDALONE=false \
    NEXT_TELEMETRY_DISABLED=1
RUN rm -rf .next out && npm run build \
    && test -s out/index.html \
    && test -s out/login/index.html \
    && test -s out/account/index.html \
    && test -s out/admin/index.html \
    && test -s out/pandit/rohit-tiwari/index.html

# --- Backend: install, generate Prisma client, compile API & seed scripts ---
FROM node:20-alpine AS api
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl
COPY backend/package.json backend/package-lock.json ./
COPY backend/prisma ./prisma
RUN npm ci --include=dev
COPY backend/ ./
RUN npm run build \
    && test -s dist/main.js \
    && test -s dist-seed/prisma/seed.js

# --- Runtime ---
FROM node:20-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl
# STORAGE_ROOT=/data stores public uploads (/data/uploads), KYC docs (/data/kyc),
# and staged Pandit avatar changes (/data/avatar-pending). Mount a persistent volume at /data.
# TRUSTED_PROXY_HOPS=2 matches Cloudflare (Proxied) -> Coolify Traefik -> container.
ENV NODE_ENV=production \
    PORT=4000 \
    STORAGE_ROOT=/data \
    TRUSTED_PROXY_HOPS=2

COPY --from=api /app/package.json ./
COPY --from=api /app/node_modules ./node_modules
COPY --from=api /app/dist ./dist
COPY --from=api /app/dist-seed ./dist-seed
COPY --from=api /app/prisma ./prisma
COPY --from=web /web/out ./public/client

RUN mkdir -p /data/uploads /data/kyc /data/avatar-pending \
      /app/public/uploads /app/storage/kyc /app/storage/avatar-pending \
    && chown -R node:node /app /data
USER node

EXPOSE 4000

# Use /api/v1/health/live during MAINTENANCE_MODE=true (ready intentionally returns 503 while paused),
# and /api/v1/health/ready during normal operation so unready DB deploys fail rolling health checks.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD sh -c 'p="/api/v1/health/ready"; case "$(printf "%s" "${MAINTENANCE_MODE:-}" | tr "[:upper:]" "[:lower:]" | tr -d " \t\r\n")" in 1|true|yes|on) p="/api/v1/health/live";; esac; wget -qO- "http://127.0.0.1:${PORT:-4000}${p}" >/dev/null || exit 1'

# Default DATABASE_URL_UNPOOLED to DATABASE_URL when using single non-pooled Coolify Postgres,
# apply pending migrations using the pinned local Prisma binary, and exec Node as PID 1 for SIGTERM hooks.
CMD ["sh", "-c", "export DATABASE_URL_UNPOOLED=\"${DATABASE_URL_UNPOOLED:-$DATABASE_URL}\" && ./node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
