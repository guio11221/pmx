-- AlterTable
ALTER TABLE "Machine" ADD COLUMN "lastApps" JSONB NOT NULL DEFAULT '[]';
