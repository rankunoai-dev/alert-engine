-- AlterTable
ALTER TABLE "Monitor" ADD COLUMN "approvedAt" DATETIME;

-- Monitors that existed before admin approval was introduced stay running.
UPDATE "Monitor" SET "approvedAt" = "createdAt";
