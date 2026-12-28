-- CreateEnum
CREATE TYPE "IssueStatus" AS ENUM ('open', 'resolved', 'ignored');

-- CreateTable
CREATE TABLE "Issue" (
    "id" UUID NOT NULL,
    "appId" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source" TEXT,
    "stack" TEXT NOT NULL,
    "before" TEXT NOT NULL,
    "status" "IssueStatus" NOT NULL DEFAULT 'open',
    "count" INTEGER NOT NULL,
    "firstSeenAt" TIMESTAMPTZ NOT NULL,
    "lastSeenAt" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "Issue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueHour" (
    "issueId" UUID NOT NULL,
    "at" TIMESTAMPTZ NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "IssueHour_pkey" PRIMARY KEY ("issueId","at")
);

-- CreateTable
CREATE TABLE "Alerts" (
    "userId" UUID NOT NULL,
    "webhookUrl" TEXT,
    "crashed" BOOLEAN NOT NULL DEFAULT true,
    "gaveUp" BOOLEAN NOT NULL DEFAULT true,
    "unhealthy" BOOLEAN NOT NULL DEFAULT true,
    "issue" BOOLEAN NOT NULL DEFAULT true,
    "offline" BOOLEAN NOT NULL DEFAULT true,
    "offlineSeconds" INTEGER NOT NULL DEFAULT 120,

    CONSTRAINT "Alerts_pkey" PRIMARY KEY ("userId")
);

-- CreateIndex
CREATE INDEX "Issue_lastSeenAt_idx" ON "Issue"("lastSeenAt");

-- CreateIndex
CREATE UNIQUE INDEX "Issue_appId_fingerprint_key" ON "Issue"("appId", "fingerprint");

-- CreateIndex
CREATE INDEX "IssueHour_at_idx" ON "IssueHour"("at");

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_appId_fkey" FOREIGN KEY ("appId") REFERENCES "App"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueHour" ADD CONSTRAINT "IssueHour_issueId_fkey" FOREIGN KEY ("issueId") REFERENCES "Issue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alerts" ADD CONSTRAINT "Alerts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
