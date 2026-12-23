# Running Param Darshan on Coolify

This guide runs Param Darshan in a single container on a VPS managed by Coolify
behind Cloudflare (`Proxied`) and Coolify's Traefik reverse proxy.

## What runs where

| Component | Runtime location |
|---|---|
| Frontend (static Next.js export), REST API, Socket.IO (`/chat`), scheduled jobs | **One container**, built from the root `Dockerfile` |
| PostgreSQL | Coolify PostgreSQL 17 (migrated from Supabase / Neon) |
| Redis | Coolify Redis 7 (recommended; shares Socket.IO room state via `RedisIoAdapter`, `DbActivityCoordinator` signals, presence sets, and revoked JWT blacklist) |
| Uploads, KYC documents, and staged Pandit avatar requests | Persistent Coolify volume mounted at `/data` (`uploads`, `kyc`, `avatar-pending`) |
| Live video & audio | **LiveKit Cloud**, unchanged (media traffic bypasses the app server) |

**Why not `docker-compose.yml`?** Its `nginx` container binds ports `80`/`443`
which Coolify's Traefik proxy already owns, and its `livekit` service expects
host/UDP port bindings. Leave `docker-compose.yml`, `backend/Dockerfile`, and
`frontend/Dockerfile` untouched for VPS/LiveKit setups.

**Run exactly one replica.** `CronTasksService` (active whenever `RUN_CRONS` is
not `'false'`), `TokenAwareThrottlerGuard`'s per-email buckets,
`InMemoryChatCache`, and `ChatGateway`'s active video-request queues run inside
this Node process; a second replica would duplicate cron runs and split those
in-memory states.

---

## 1. Create Coolify Resources

In Coolify (for example, project `param-darshan`):

1. **PostgreSQL 17** — create the database and schedule automated backups (e.g., daily to S3/R2).
2. **Redis 7** — create a Redis service in the same Coolify project/network.
3. **Application** pointing to this GitHub repository, branch `main`:
   - **Build Pack:** `Dockerfile`, **Dockerfile Location:** `/Dockerfile`
   - **Ports Exposes:** `4000`
   - **Domain (temporary verification):** start with a temporary HTTPS domain such as `https://new.paramdarshan.com`
   - **Persistent Storage:** attach a persistent **Volume** (or `node`-writable directory) mounted at destination `/data`
   - **Health Check:** path `/api/v1/health/ready`, port `4000` *(if you set `MAINTENANCE_MODE=true`, change Coolify's UI health check to `/api/v1/health/live`, because `/health/ready` intentionally returns HTTP `503` while paused; the `Dockerfile`'s own `HEALTHCHECK` handles this automatically)*
   - **WebSockets:** make sure Cloudflare **WebSockets** are enabled so Socket.IO works cleanly.

---

## 2. Environment Variables

Copy your production secrets from the current deployment. Do **not** regenerate
these keys unless you intend to invalidate existing data/sessions:

- `ENCRYPTION_MASTER_KEY` — encrypts admin 2FA TOTP secrets and private link data. Changing it makes existing encrypted rows unreadable.
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` — changing these logs all users out. (`JWT_2FA_SECRET`, if unset, is deterministically derived from `JWT_ACCESS_SECRET` via `HMAC-SHA256`, so rotating `JWT_ACCESS_SECRET` also changes derived 2FA secrets.)

| Variable | Value |
|---|---|
| `DOMAIN` | **Testing:** `new.paramdarshan.com` → **Cutover:** `paramdarshan.com` |
| `FRONTEND_ORIGIN` | **Testing:** `https://new.paramdarshan.com` → **Cutover:** `https://paramdarshan.com` *(must match the active browser origin so CORS, cookies, sitemap, and OAuth work cleanly)* |
| `DATABASE_URL` | Coolify Postgres internal URL (`postgresql://user:pass@host:5432/db?schema=public`) |
| `DATABASE_URL_UNPOOLED` | Same internal Postgres URL (or direct session URL if using a pooler; falls back to `DATABASE_URL` at container boot if omitted) |
| `DB_CONNECTION_LIMIT` | `10` *(default `5` when omitted)* |
| `REDIS_URL` | Coolify Redis internal URL (`redis://:pass@host:6379`) |
| `TRUSTED_PROXY_HOPS` | Already `2` in `Dockerfile` (`Cloudflare -> Traefik -> Node`). Use `1` only if Cloudflare proxy is bypassed (`DNS Only`) |
| `MAINTENANCE_MODE` | `false` *(set `true` only to serve the HTTP `503` maintenance page; see Health Check note above)* |
| `ENCRYPTION_MASTER_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_2FA_SECRET` *(if set)*, `INTERNAL_KEY` | Same as production |
| `LIVEKIT_URL`, `LIVEKIT_HOST`, `LIVEKIT_PUBLIC_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | LiveKit Cloud project URLs and keys (`LIVEKIT_URL` / `LIVEKIT_HOST` share the `https://` API host; `LIVEKIT_PUBLIC_URL` uses `wss://...`) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **Test keys** while on the temporary domain; **live keys** before cutover |
| `ALLOW_MOCK_PAYMENTS` | `false` |
| `BREVO_API_KEY`, `BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, `SMTP_HOST`, `SMTP_PORT`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `STAFF_INBOX_EMAIL` | Same as production |
| `ASTROLOGICS_API_KEY`, `ASTROLOGICS_BASE_URL`, `ASTROLOGICS_MAX_RPS`, `ASTROLOGICS_MAX_CONCURRENCY`, `KUNDLI_DAILY_CREDIT_CAP` | Same as production |
| `ADMIN_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` | Same as production |
| `THROTTLE_LIMIT`, `THROTTLE_PER_EMAIL_LIMIT`, `CRON_IDLE_SWEEP_MS`, `STRICT_MIGRATION_READINESS` | Optional runtime tuning (same as production) |
| `ENABLE_SWAGGER` | `false` |

### Build Variables (tick **Build Variable** in Coolify)
Baked into the Next.js static export during `docker build`:
- `NEXT_PUBLIC_SITE_URL`: `https://new.paramdarshan.com` while testing (or `https://paramdarshan.com` for production)
- `NEXT_PUBLIC_BOOKINGS_ENABLED`: match your live setting (`false` or `true`)

**Already configured by the `Dockerfile`:** `NODE_ENV=production`, `PORT=4000`, `STORAGE_ROOT=/data`, `TRUSTED_PROXY_HOPS=2`.

**Do not set on Coolify:** `NEXT_PUBLIC_API_URL` (leaving it unset makes the browser call same-origin `/api/v1`), `NEXT_PUBLIC_LIVEKIT_URL` (returned dynamically by the backend API), `RUN_CRONS=false` (leaving unset runs `CronTasksService` in this container), or compose-only `POSTGRES_*` / `APP_DB_*` / `REDIS_PASSWORD`.

---

## 3. Migrate Data (Database + Persistent Files)

### A. PostgreSQL (from Supabase session pooler port `5432`, or Neon direct URL)
Use the **direct / session pooler URL** (port `5432` on Supabase, never transaction pooler `6543`):

```bash
docker run --rm postgres:17-alpine pg_dump "<direct-or-5432-db-url>" --no-owner --no-privileges > /root/param.sql
docker ps --format '{{.Names}}  {{.Image}}' | grep postgres
docker exec -i <postgres-container> psql -U <db-user> -d <db-name> -v ON_ERROR_STOP=1 < /root/param.sql
rm -f /root/param.sql
```

`_prisma_migrations` is transferred with the dump, so `./node_modules/.bin/prisma migrate deploy` at container boot starts cleanly without drift. You can verify row parity against `scripts/db-parity-check.sql`.

### B. Persistent Files (`uploads`, `kyc`, `avatar-pending`)
On Hostinger, persistent files live outside versioned builds under:
`domains/paramdarshan.com/persistent-storage/` (`uploads/`, `kyc/`, and `avatar-pending/`).

Archive all three over SFTP / Hostinger File Manager (never share KYC documents over public chat/email) and extract into Coolify's `/data` volume (owned by UID/GID `1000:1000`, the container's `node` user):

```bash
docker volume ls
V=/var/lib/docker/volumes/<app-data-volume>/_data   # or the Coolify bind-mount host path
unzip /root/param-files.zip -d /root/param-files
mkdir -p "$V/uploads" "$V/kyc" "$V/avatar-pending"
[ -d /root/param-files/uploads ] && cp -a /root/param-files/uploads/. "$V/uploads/"
[ -d /root/param-files/kyc ] && cp -a /root/param-files/kyc/. "$V/kyc/"
[ -d /root/param-files/avatar-pending ] && cp -a /root/param-files/avatar-pending/. "$V/avatar-pending/"
chown -R 1000:1000 "$V"
rm -rf /root/param-files /root/param-files.zip
```

---

## 4. LiveKit & Cloudflare

1. Ensure LiveKit Cloud keys in Coolify match your active LiveKit Cloud project.
2. In **LiveKit Cloud → Settings → Webhooks**, verify webhook URL:
   `https://paramdarshan.com/api/v1/webhooks/livekit` signed with the same `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`.
3. In **Cloudflare**:
   - **SSL/TLS mode:** `Full (strict)`
   - **Network → WebSockets:** `On`

---

## 5. Temporary Domain Smoke Checklist (`https://new.paramdarshan.com`)

- [ ] `/api/v1/health/ready` returns `200` (`{"status":"ready","database":"connected"}`).
- [ ] Container startup logs contain **zero** `Cannot prepare writable storage directory` warnings.
- [ ] Home, `/pooja/`, `/kundli/`, `/pandit/rohit-tiwari/`, `/login/`, and `/account/` render cleanly in English & Hindi.
- [ ] Uploaded Pandit avatars under `/uploads/...` load (`200`), and pending Admin KYC / avatar previews work.
- [ ] Socket.IO connects cleanly (`/socket.io/`), live stream playback + chat + viewer count update in real time.
- [ ] Razorpay **test** order + webhook, Brevo email, and Kundli generation work cleanly.

---

## 6. Production Cutover & Rollback

1. Pause Hostinger deploys; take a final database dump and `uploads`/`kyc`/`avatar-pending` sync while no live broadcast is running.
2. Switch Razorpay keys to **live** (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`).
3. Update Coolify domain to `https://paramdarshan.com,https://www.paramdarshan.com` and set `DOMAIN=paramdarshan.com`, `FRONTEND_ORIGIN=https://paramdarshan.com`, `NEXT_PUBLIC_SITE_URL=https://paramdarshan.com` (redeploy so `web` bakes `https://paramdarshan.com` into canonical metadata/sitemap).
4. Point Cloudflare DNS A/AAAA records for `@` and `www` to the VPS IP (`Proxied`), verify SSL/WebSockets, and re-run Step 5 on `https://paramdarshan.com`.
5. Keep Hostinger intact for 7 days as an instant fallback (**Rollback:** point Cloudflare DNS back to Hostinger).
