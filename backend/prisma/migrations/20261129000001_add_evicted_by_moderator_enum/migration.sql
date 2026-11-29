-- Add missing ViewingSessionStatus enum value introduced alongside moderation kick/block.
-- IF NOT EXISTS ensures idempotency on DBs previously synced via prisma db push.
ALTER TYPE "ViewingSessionStatus" ADD VALUE IF NOT EXISTS 'EVICTED_BY_MODERATOR';
