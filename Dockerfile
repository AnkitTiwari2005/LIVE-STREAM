# ==============================================================================
# Single-container image for Coolify: website + API + scheduled jobs
#
# Builds the static Next.js export and the NestJS API from source, then serves
# both from one Node process, the same way the Hostinger deployment does
# (main.ts mounts public/client). Video stays on LiveKit Cloud, so this
# container never carries media traffic. See DEPLOY-COOLIFY.md.
#
# backend/Dockerfile, frontend/Dockerfile and docker-compose.yml are untouched;
# this file only adds a way to run everything as one app behind Coolify.
# ==============================================================================

# --- Frontend: static export, as scripts/sync-client.sh builds it ---
FROM node:20-alpine AS web
WORKDIR /web
RUN apk add --no-cache libc6-compat
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
# NEXT_PUBLIC_* values are baked into the static files at build time.
# NEXT_PUBLIC_API_URL is left unset so the site calls its own /api/v1.
ARG NEXT_PUBLIC_SITE_URL=https://paramdarshan.com
ARG NEXT_PUBLIC_BOOKINGS_ENABLED=false
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_BOOKINGS_ENABLED=$NEXT_PUBLIC_BOOKINGS_ENABLED \
    BUILD_STANDALONE=false \
    NEXT_TELEMETRY_DISABLED=1
RUN rm -rf .next out && npm run build && test -s out/index.html && test -s out/pandit/rohit-tiwari/index.html

# --- Backend: install and compile ---
FROM node:20-alpine AS api
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl
COPY backend/package.json backend/package-lock.json ./
COPY backend/prisma ./prisma
RUN npm ci
COPY backend/ ./
RUN npm run build

# --- Runtime ---
FROM node:20-alpine AS runtime
WORKDIR /app
RUN apk add --no-cache libc6-compat openssl
# STORAGE_ROOT puts uploads in /data/uploads, KYC files in /data/kyc, and staged
# Pandit avatar requests in /data/avatar-pending. Mount a persistent volume at /data.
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

RUN mkdir -p /data/uploads /data/kyc /data/avatar-pending && chown -R node:node /app /data
USER node

EXPOSE 4000

# /health/ready checks the database, so a container that cannot reach
# Postgres is reported unhealthy rather than "running".
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health/ready >/dev/null || exit 1

# Migrations first, so a deploy that changes the schema cannot start
# against an old one. Crons run in this process (RUN_CRONS unset).
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && exec node dist/main.js"]
