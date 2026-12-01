# Neon -> Supabase (Free) migration runbook

**Status: COMPLETE (2026-12-01)** — Production (`paramdarshan.com`, Hostinger Mumbai) cut over cleanly to Supabase (`PARAM DARSHAN`, Mumbai `ap-south-1`, PG `17.12`); `ep-cool-art` parity verified `IDENTICAL` and retained untouched as the 7-day rollback copy until `2026-12-08`.

Replaces the earlier plan. Every command below was executed against a real PostgreSQL 16 in a sandbox
(26 tables, 10 migrations, seeded money data); only things that need your real accounts are marked **[YOU]**.
Never paste real keys/passwords into git, chat or any file in this repo - they live only in Hostinger's env-var panel.

## 0. Before anything (10 min)  [YOU]
1. Supabase project region must be Mumbai `ap-south-1` or Singapore `ap-southeast-1` (cannot be changed later: recreate while empty).
2. Rotate the `sb_secret_...` key that was pasted in chat (Project Settings -> API Keys). The app does not use Supabase API keys at all.
3. Supabase -> **Connect** -> copy the two *pooler* strings exactly (host is `aws-0-...` OR `aws-1-...` depending on the project; do not type it from memory).
   Never use `db.<ref>.supabase.co` (IPv6-only on Free; Hostinger cannot reach it). URL-encode the password (`@` -> `%40`, `#` -> `%23` ...).
4. Dashboard -> Project Settings -> **Data API: disable** (the app talks to Postgres through Prisma only).
5. Install `pg_dump` / `psql` whose major version is >= Neon's (`SELECT version();` on Neon). Use the SAME package for both tools
   (pg_dump 16.15+/17+/18 writes `\restrict` lines that older psql cannot read).
6. Export (shell only, never saved to a file in the repo):
   `OLD_UNPOOLED_URL` (Neon direct URL), `NEW_SESSION_URL` (Supabase pooler, port **5432**).

## 1. Lock the new database BEFORE importing data  [YOU]
Supabase's default privileges give `anon`/`authenticated` access to every new `public` table through the REST API.
SQL Editor -> run `scripts/supabase-lockdown.sql` (idempotent; the last two SELECTs must return 0 rows).
*Verified:* afterwards `anon`/`authenticated` get "permission denied" on every table while the owner / Prisma role still works.

## 2. Dry run (zero production impact)  [YOU]
```bash
BACKUP_PASSPHRASE=... DATABASE_URL_UNPOOLED="$OLD_UNPOOLED_URL" BACKUP_DIR=./bk bash scripts/backup-neon.sh
RESTORE_TARGET_URL="$NEW_SESSION_URL" BACKUP_PASSPHRASE=... bash scripts/restore-neon.sh ./bk/neon_<stamp>.sql.gz
psql "$NEW_SESSION_URL" -f scripts/supabase-lockdown.sql          # re-run: a --clean restore recreates tables WITHOUT RLS
psql "$OLD_UNPOOLED_URL" -q -X -A -t -f scripts/db-parity-check.sql > parity_old.txt
psql "$NEW_SESSION_URL"  -q -X -A -t -f scripts/db-parity-check.sql > parity_new.txt
diff parity_old.txt parity_new.txt && echo IDENTICAL
cd backend && DATABASE_URL_UNPOOLED="$NEW_SESSION_URL" DATABASE_URL="$NEW_SESSION_URL" npx prisma migrate status   # "Database schema is up to date!" (10 migrations)
```
The scripts (fixed in this patch) strip Prisma-only URL params, dump only schema `public`, remove the `CREATE/DROP SCHEMA public`
statements, drop `SET transaction_timeout` (PG17 -> PG<=16), and restore in ONE transaction (all or nothing).
`db-parity-check.sql` compares **all 26 tables** (row count + content hash), wallet/earning sums, enum values, indexes, foreign keys and
the migration list - the old plan only compared 12 tables and two sums.

## 3. Cutover (about 5 minutes, off-peak e.g. 03:00 IST)  [YOU]
The old plan said "pause testing". That is not enough: real users or a Razorpay webhook can still write to Neon *after* the final dump and be lost.
1. Hostinger -> **stop** the Node app (no writes can happen). Razorpay retries failed webhook deliveries - confirm the retry window in Razorpay Dashboard -> Webhooks.
2. Final dump (step 2 commands, new timestamp) -> restore -> `supabase-lockdown.sql` -> parity `diff` must be IDENTICAL.
3. Hostinger env vars - change **only** these two (keep every other secret):
   - `DATABASE_URL` = `postgresql://postgres.<ref>:<ENC_PASSWORD>@<exact transaction-pooler host>:6543/postgres?pgbouncer=true&connection_limit=5&sslmode=require`
   - `DATABASE_URL_UNPOOLED` = `postgresql://postgres.<ref>:<ENC_PASSWORD>@<exact pooler host>:5432/postgres?sslmode=require`
   (`pgbouncer=true` and `sslmode=require` are now also added automatically by `PrismaService` when the port is 6543 / host is `*.supabase.com`.)
4. Start the app. Check `/api/v1/health/live` -> 200, `/api/v1/health/ready` -> `{"status":"ready","database":"connected"}`.
5. Smoke test: log in, `/account` wallet balance, `/studio/streams`, a `/pandit/...` page, one small test top-up if you can.
6. Watch the Hostinger logs for 10 minutes: look for `prepared statement`, `too many connections`, `DATABASE MIGRATIONS PENDING`.

## 4. cron-job.org (already created)
- URL `https://paramdarshan.com/api/v1/health/ready` (not `/live`: it does not touch the DB), GET, timeout 15 s, failure + recovery emails ON.
- Supabase Free pauses a project after 7 days without database activity: one request every few hours is enough. While you are still on Neon, keep it at
  every 6 h (`0 */6 * * *`) or disabled (every 15 min keeps Neon awake and burns its compute hours). After cutover `*/15 * * * *` is fine and also keeps the Node process warm.
- `/ready` no longer echoes the database error text to the public (it can contain the DB host); the real reason is in the server log.

## 5. After cutover
- Keep Neon untouched for 7 days = rollback (switch the two env vars back). Anything written to Supabase after cutover is NOT in Neon.
- Supabase Free has **no automatic backups**. Nightly (cron on a trusted machine):
  `DATABASE_URL_UNPOOLED="$NEW_SESSION_URL" BACKUP_PASSPHRASE=... RCLONE_TARGET=... bash scripts/backup-neon.sh`, and do one restore drill into a scratch database per month.
- After any future `npx prisma migrate deploy`, re-run `scripts/supabase-lockdown.sql` (new tables inherit Supabase's open default grants unless the default-privileges lines ran).
- Delete local plaintext dumps once verified (they contain emails and password hashes).
- Never run `pg_dump --clean` WITHOUT the fixed scripts against Supabase: the raw dump contains `DROP SCHEMA "public"`.

## What I could not verify here (needs your accounts)  **[NOT VERIFIED]**
Real Supabase connectivity and pooler pool-size limits; Neon/Supabase server versions; Hostinger env-var panel + restart; Razorpay retry window;
cron-job.org TEST RUN; the `rest/v1` curl being refused with the Data API disabled. Everything database-side was simulated on PostgreSQL 16, not on Supavisor itself.
