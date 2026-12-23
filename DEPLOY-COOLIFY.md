# Running Param Darshan on Coolify

This moves Param Darshan from Hostinger Node.js hosting to a VPS running
Coolify (with Cloudflare proxy, automated backups, and persistent storage
configured on the server first).

## What runs where

| Piece | Where |
|---|---|
| Website (static Next.js export), API, Socket.IO, scheduled jobs | **One container**, built from the root `Dockerfile` |
| Postgres | Coolify PostgreSQL 17 (migrated from Neon/Supabase) |
| Redis | Coolify Redis (keeps Socket.IO room sync, `DbActivityCoordinator`, presence, and token blacklist working across restarts) |
| Uploads, KYC documents, and staged avatar updates | A persistent volume mounted at `/data` (`uploads`, `kyc`, `avatar-pending`) |
| Live video | **LiveKit Cloud**, unchanged. Video never passes through the server |

**Why not `docker-compose.yml`?** Its nginx needs ports 80/443, which
Coolify's proxy already owns, and its LiveKit server needs raw UDP ports
and host networking. Keep it for a future dedicated LiveKit server; it
isn't used here.

**Run exactly one replica.** Scheduled jobs (`CronTasksService`, active
when `RUN_CRONS` is unset) run inside this process, and per-email auth
throttles, chat rate limits/mutes (`InMemoryChatCache`), and active
video-request queues (`ChatGateway`) are held in memory — running a second
replica would double-run crons and split those in-memory states.

---

## 1. Create the resources

In Coolify, project `param-darshan`:

1. **PostgreSQL 17.** Start it. Under **Backups**, add a daily schedule to
   the R2 backup bucket.
2. **Redis 7.**
3. **Application** from this GitHub repo, branch `main`.
   The repo is private: its owner must grant access to your GitHub
   account before the Coolify GitHub App can see it.
   - Build pack: **Dockerfile**, location `/Dockerfile`
   - Ports exposed: `4000`
   - Domain: a temporary one first, e.g. `https://new.paramdarshan.com`
   - **Persistent storage:** add a volume, destination path `/data`
   - Health check: path `/api/v1/health/ready`, port `4000` *(if you ever set `MAINTENANCE_MODE=true`, switch Coolify's health check to `/api/v1/health/live` so `503` maintenance responses don't trigger restarts)*

## 2. Environment variables

Copy the current values from the Hostinger deployment. Four of them
**must keep their existing values**:

- `ENCRYPTION_MASTER_KEY`: encrypts admin two-factor secrets and private
  puja links. A new value makes them unreadable.
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`: a change logs everyone out
  (and `JWT_2FA_SECRET`, if unset on Hostinger, is derived deterministically
  from `JWT_ACCESS_SECRET` via `HMAC-SHA256`, so changing `JWT_ACCESS_SECRET`
  also rotates 2FA challenge signing).

| Variable | Value |
|---|---|
| `DOMAIN` | `paramdarshan.com` |
| `FRONTEND_ORIGIN` | `https://paramdarshan.com` |
| `DATABASE_URL`, `DATABASE_URL_UNPOOLED` | **Both** set to the Postgres internal URL from Coolify |
| `DB_CONNECTION_LIMIT` | `10` |
| `REDIS_URL` | The Redis internal URL from Coolify |
| `ENCRYPTION_MASTER_KEY`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_2FA_SECRET` *(if set)*, `INTERNAL_KEY` | Same as today |
| `LIVEKIT_URL`, `LIVEKIT_HOST`, `LIVEKIT_PUBLIC_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | From the LiveKit project (step 4) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | **Test** keys on the temporary domain; live at cutover |
| `ALLOW_MOCK_PAYMENTS` | `false` |
| `BREVO_API_KEY`, `BREVO_SMTP_USER`, `BREVO_SMTP_KEY`, `SMTP_HOST`, `SMTP_PORT`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME`, `STAFF_INBOX_EMAIL` | Same as today |
| `ASTROLOGICS_API_KEY`, `ASTROLOGICS_BASE_URL`, `ASTROLOGICS_MAX_RPS`, `ASTROLOGICS_MAX_CONCURRENCY`, `KUNDLI_DAILY_CREDIT_CAP` | Same as today |
| `ADMIN_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD` | Same as today |
| `THROTTLE_LIMIT` | Same as today |
| `ENABLE_SWAGGER` | `false` |

**Build variables** (tick "Build Variable" in Coolify; they're baked into
the static site): `NEXT_PUBLIC_SITE_URL=https://paramdarshan.com`, and
`NEXT_PUBLIC_BOOKINGS_ENABLED` set to whatever the live site uses today.

Already set by the Dockerfile: `NODE_ENV=production`, `PORT=4000`,
`STORAGE_ROOT=/data`, `TRUSTED_PROXY_HOPS=2`.

Not needed here: `POSTGRES_*`, `APP_DB_*`, `REDIS_PASSWORD` (compose
only), `RUN_CRONS` (unset means jobs run in this container),
`NEXT_PUBLIC_API_URL` (unset means the site calls its own `/api/v1`),
`NEXT_PUBLIC_LIVEKIT_URL` (the API hands the LiveKit address to the
browser), and `BACKUP_PUBLIC_KEY` / `HEALTHCHECK_BACKUP_URL` /
`ALERT_WEBHOOK_URL` (the old backup scripts; Coolify does backups now).

## 3. Move the data

Run these on the server (`ssh root@<server-ip>`); no tools are needed on
your PC.

**Database from Neon/Postgres.** Use the direct (unpooled) database URL:

```bash
docker run --rm postgres:17-alpine pg_dump "<direct-db-url>" --no-owner --no-privileges > /root/param.sql
docker ps --format '{{.Names}}  {{.Image}}' | grep postgres     # find the container
docker exec -i <container> psql -U <user> -d <db> -v ON_ERROR_STOP=1 < /root/param.sql
rm /root/param.sql
```

The `_prisma_migrations` table comes across too, so `prisma migrate
deploy` at boot has nothing to do.

**Uploads, KYC documents, and staged avatar updates.** On Hostinger they live under
`domains/<domain>/persistent-storage/uploads`, `.../kyc`, and `.../avatar-pending`.
Transfer them in one encrypted/direct archive (SFTP or Hostinger File Manager).
KYC files are identity documents: don't pass them through WhatsApp or email.

```bash
docker volume ls                                   # find the app's volume
V=/var/lib/docker/volumes/<volume>/_data
unzip /root/param-files.zip -d /root/param-files
mkdir -p $V/uploads $V/kyc $V/avatar-pending
cp -a /root/param-files/uploads/. $V/uploads/
cp -a /root/param-files/kyc/. $V/kyc/
[ -d /root/param-files/avatar-pending ] && cp -a /root/param-files/avatar-pending/. $V/avatar-pending/
chown -R 1000:1000 $V                              # the image's "node" user
rm -rf /root/param-files /root/param-files.zip
```

## 4. LiveKit

1. Get the LiveKit Cloud project into **your** LiveKit account (ask the
   developer to add you as an owner), or create a new project under your
   account and use its keys. The site needs no rebuild either way.
2. LiveKit Cloud → Settings → Webhooks: URL
   `https://paramdarshan.com/api/v1/webhooks/livekit`, signed with the
   same API key the app uses.
3. Check usage against the free Build tier (5,000 participant-minutes and
   50 GB a month) once a month.

## 5. Test on the temporary domain

- [ ] `/api/v1/health/ready` returns `"status": "ready"`.
- [ ] Home, login and account pages load, in English and Hindi.
- [ ] Existing images under `/uploads/...` display.
- [ ] The logs have no `Cannot prepare writable storage directory` warning.
- [ ] A pandit goes live from the studio, a second phone watches
      `/stream/<id>`, and chat and the viewer count update instantly.
- [ ] A Razorpay **test** coin purchase completes and its webhook arrives.
- [ ] A password-reset email (Brevo) arrives.
- [ ] A free kundli generates (AstroLogics).

## 6. Cutover

1. Ask the developer to stop deploying to Hostinger. Take a fresh database
   dump and fresh copies of `uploads`, `kyc`, and `avatar-pending` (step 3),
   and restore them with the app stopped.
2. Switch Razorpay to the **live** keys. If Razorpay's webhook points at
   `https://paramdarshan.com/...` it stays as it is.
3. Set the app's domains to `https://paramdarshan.com,https://www.paramdarshan.com`
   and start it.
4. In Cloudflare, point both records at the server IP, **Proxied**.
5. Repeat the checks in step 5 on the real domain.

Leave the Hostinger deployment alone for a week, then the developer can
remove it and the old database project.

**Rollback:** point the Cloudflare records back at Hostinger.

## Backups

- Database: Coolify, daily, to R2.
- `/data` (`uploads`, `kyc`, and `avatar-pending`): nightly persistent-volume backup.

## Changes made for this setup

- New: root `Dockerfile`, root `.dockerignore`, this file.
- `backend/src/main.ts`: the number of trusted proxies comes from
  `TRUSTED_PROXY_HOPS` (default `1`, so Hostinger behaves exactly as
  before).
- Nothing in `docker-compose.yml`, `backend/Dockerfile` or
  `frontend/Dockerfile` changed.
