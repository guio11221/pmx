-- AlterTable
ALTER TABLE "Alerts" ADD COLUMN "release" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "Release" (
    "id" UUID NOT NULL,
    "machineId" UUID NOT NULL,
    "root" TEXT NOT NULL,
    "apps" TEXT[],
    "fromId" TEXT NOT NULL,
    "fromTitle" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "toTitle" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,
    "undoneAt" TIMESTAMPTZ(3),
    "status" TEXT NOT NULL,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],

    CONSTRAINT "Release_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Release_machineId_root_at_key" ON "Release"("machineId", "root", "at");

-- CreateIndex
CREATE INDEX "Release_at_idx" ON "Release"("at");

-- AddForeignKey
ALTER TABLE "Release" ADD CONSTRAINT "Release_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
