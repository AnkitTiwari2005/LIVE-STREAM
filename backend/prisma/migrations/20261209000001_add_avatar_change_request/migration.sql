-- CreateEnum
CREATE TYPE "AvatarRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- CreateTable: AvatarChangeRequest
CREATE TABLE "AvatarChangeRequest" (
    "id"              TEXT NOT NULL,
    "userId"          TEXT NOT NULL,
    "storageKey"      VARCHAR(255) NOT NULL,
    "avatarUrl"       VARCHAR(500) NOT NULL,
    "status"          "AvatarRequestStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedById"    TEXT,
    "rejectionReason" VARCHAR(300),
    "reviewedAt"      TIMESTAMPTZ,
    "createdAt"       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AvatarChangeRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AvatarChangeRequest_userId_status_idx" ON "AvatarChangeRequest"("userId", "status");
CREATE INDEX "AvatarChangeRequest_status_createdAt_idx" ON "AvatarChangeRequest"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "AvatarChangeRequest" ADD CONSTRAINT "AvatarChangeRequest_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AvatarChangeRequest" ADD CONSTRAINT "AvatarChangeRequest_reviewedById_fkey"
    FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
