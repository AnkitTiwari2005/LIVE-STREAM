# Param Darshan — Developer Notes

Last updated: `2026-12-01`

## 1. Where Everything Lives

- **App & Static Client (`paramdarshan.com`):** Hostinger Business Node.js (**Mumbai** datacenter). Pushes to `origin/main` trigger Hostinger Git auto-deployment (`backend/` NestJS build + restart, serving `backend/public/client`).
- **Database:** Supabase Free (`PARAM DARSHAN`, **Mumbai `ap-south-1`**, PostgreSQL `17.12`, **Data API disabled**, RLS lockdown enabled via [scripts/supabase-lockdown.sql](../scripts/supabase-lockdown.sql)).
  - **Port `6543` (`DATABASE_URL` — Supavisor Transaction Pooler):** Used by the running NestJS/Prisma app (`?pgbouncer=true&connection_limit=5&sslmode=require`; also auto-enforced by [backend/src/database/prisma.service.ts](../backend/src/database/prisma.service.ts)).
  - **Port `5432` (`DATABASE_URL_UNPOOLED` — Supavisor Session Pooler):** Used for `npx prisma migrate deploy`, `pg_dump`, `psql`, and nightly backups (`?sslmode=require`).
- **Uploaded Files (Outside Database):** Stored on Hostinger persistent filesystem (`<domain-root>/persistent-storage/uploads` and `<domain-root>/persistent-storage/kyc` when `STORAGE_ROOT` is unset; see [backend/src/common/storage-paths.util.ts](../backend/src/common/storage-paths.util.ts)). Not stored in PostgreSQL.
- **Automated Backups & Drills:** GitHub Actions ([.github/workflows/db-backup.yml](../.github/workflows/db-backup.yml) nightly at `21:30 UTC` / `03:00 IST` using `age`, 30-day artifact retention; [.github/workflows/db-restore-drill.yml](../.github/workflows/db-restore-drill.yml) monthly on the 1st at `22:00 UTC`).
  - If `db-restore-drill` fails once with a small parity diff, re-run it (a live write during the run can cause this). A repeated failure is real.
  - When Supabase upgrades to PG 18, update the `postgresql-client-17` install in both workflows.
- **Uptime & DB Keep-Alive Monitor:** `cron-job.org` polling `GET https://paramdarshan.com/api/v1/health/ready` (prevents Supabase Free 7-day auto-pause and keeps Node warm).

---

## 2. Production Environment Variables (47 Names on Hostinger — Zero Values Here)

| # | Name | Purpose |
|---|------|---------|
| 1 | `NODE_ENV` | Runtime mode (`production`) — enables strict security/cookie/env checks |
| 2 | `PORT` | HTTP listen port (`4000`) behind Hostinger Passenger proxy |
| 3 | `DOMAIN` | Primary domain (`paramdarshan.com`) |
| 4 | `FRONTEND_ORIGIN` | Allowed CORS & Socket.IO origin |
| 5 | `NEXT_PUBLIC_API_URL` | Frontend API base path (`/api/v1`) |
| 6 | `NEXT_PUBLIC_SITE_URL` | Canonical public site URL (`https://paramdarshan.com`) |
| 7 | `DATABASE_URL` | Prisma runtime DB connection (Supabase transaction pooler, port `6543`) |
| 8 | `DATABASE_URL_UNPOOLED` | Direct/session DB connection for migrations & tools (Supabase session pooler, port `5432`) |
| 9 | `NEON_BRANCH` | Legacy Neon branch label (`production`, unused on Supabase) |
| 10 | `POSTGRES_USER` | Legacy container/bootstrap DB user variable |
| 11 | `POSTGRES_DB` | Legacy container/bootstrap DB name variable |
| 12 | `APP_DB_USER` | Legacy non-superuser DB role name variable |
| 13 | `ENCRYPTION_MASTER_KEY` | Master AES-256 key for encrypting stored sensitive fields (e.g. TOTP secrets) |
| 14 | `JWT_ACCESS_SECRET` | Signing key for short-lived access JWTs |
| 15 | `JWT_REFRESH_SECRET` | Signing key for refresh JWTs |
| 16 | `INTERNAL_KEY` | Shared key authenticating internal/service endpoints |
| 17 | `LIVEKIT_HOST` | LiveKit server HTTPS API host |
| 18 | `LIVEKIT_URL` | LiveKit WebSocket/signaling URL used by backend |
| 19 | `LIVEKIT_API_KEY` | LiveKit Cloud API key for room & token generation |
| 20 | `LIVEKIT_API_SECRET` | LiveKit Cloud API secret for JWT/webhook verification |
| 21 | `NEXT_PUBLIC_LIVEKIT_URL` | Public LiveKit WebSocket URL passed to browser SDK |
| 22 | `RAZORPAY_KEY_ID` | Razorpay Live API key ID (`rzp_live_...`) |
| 23 | `RAZORPAY_KEY_SECRET` | Razorpay Live API key secret |
| 24 | `RAZORPAY_WEBHOOK_SECRET` | HMAC secret verifying `POST /api/v1/payments/webhook` |
| 25 | `BREVO_API_KEY` | Brevo HTTP API key for transactional emails |
| 26 | `BREVO_SMTP_KEY` | Brevo SMTP password/key |
| 27 | `BREVO_SMTP_USER` | Brevo SMTP login username |
| 28 | `SMTP_HOST` | Outbound SMTP hostname |
| 29 | `SMTP_PORT` | Outbound SMTP port |
| 30 | `EMAIL_FROM_ADDRESS` | Sender email address for transactional emails |
| 31 | `EMAIL_FROM_NAME` | Sender display name for transactional emails |
| 32 | `GOOGLE_CLIENT_ID` | Google OAuth client ID (placeholder unless enabled) |
| 33 | `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| 34 | `GOOGLE_CALLBACK_URL` | Google OAuth redirect callback URL |
| 35 | `RUN_CRONS` | Enables scheduled background jobs in-process when `true` (`false` in single-web serverless setups) |
| 36 | `R2_ACCOUNT_ID` | Cloudflare R2 account ID (optional object storage) |
| 37 | `R2_ACCESS_KEY` | Cloudflare R2 access key |
| 38 | `R2_SECRET_KEY` | Cloudflare R2 secret key |
| 39 | `R2_BUCKET` | Cloudflare R2 bucket name |
| 40 | `R2_PUBLIC_URL` | Cloudflare R2 public CDN URL |
| 41 | `BACKUP_PUBLIC_KEY` | `age` public key for encrypted database backups |
| 42 | `HEALTHCHECK_BACKUP_URL` | Optional dead-man switch ping URL after backup completion |
| 43 | `ALERT_WEBHOOK_URL` | Optional webhook URL for admin/ops alerts |
| 44 | `ASTROLOGICS_API_KEY` | Upstream Kundli/astrology provider API key |
| 45 | `ASTROLOGICS_MAX_RPS` | Rate limit (requests/sec) for Kundli upstream calls |
| 46 | `ASTROLOGICS_MAX_CONCURRENCY` | Max concurrent upstream Kundli requests |
| 47 | `KUNDLI_DAILY_CREDIT_CAP` | Daily upstream Kundli API quota cap |

---

## 3. Deploying Schema Migrations

Always run migrations against the **session pooler (port `5432`)**, never port `6543`, and re-lock new tables immediately afterwards:

```bash
cd backend
DATABASE_URL_UNPOOLED="$SUPABASE_SESSION_URL" DATABASE_URL="$SUPABASE_SESSION_URL" npx prisma migrate deploy
cd ..
psql "$SUPABASE_SESSION_URL" -v ON_ERROR_STOP=1 -f scripts/supabase-lockdown.sql
```

Verify both queries at the end of `supabase-lockdown.sql` return `0 rows`.

---

## 4. Restoring & Rollback

- **Restore an encrypted backup (`.sql.gz.age` or `.sql.gz.enc`):**
  ```bash
  RESTORE_TARGET_URL="$TARGET_SESSION_URL" BACKUP_PRIVATE_KEY_PATH=~/.age/key.txt bash scripts/restore-neon.sh /path/to/neon_<stamp>.sql.gz.age
  psql "$TARGET_SESSION_URL" -v ON_ERROR_STOP=1 -f scripts/supabase-lockdown.sql
  psql "$TARGET_SESSION_URL" -q -X -A -t -f scripts/db-parity-check.sql
  ```
- **7-day emergency rollback (until `2026-12-08`):**
  1. In Hostinger hPanel → Environment Variables, set `DATABASE_URL` and `DATABASE_URL_UNPOOLED` back to the saved Neon `ep-cool-art` values.
  2. Apply changes / restart the Node app and verify `/api/v1/health/ready`.
  3. *(Note: writes made on Supabase after `2026-12-01` do not exist in `ep-cool-art`.)*

---

## 5. Pending Scheduled Cleanup

- [ ] **2026-12-08:** delete Neon `ep-cool-art` after >= 3 successful Supabase backups and 1 restore drill.
