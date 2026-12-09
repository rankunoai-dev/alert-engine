-- AlterTable
ALTER TABLE "EngineRun" ADD COLUMN "alertCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EngineRun" ADD COLUMN "suppressedCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Finding" ADD COLUMN "groupKey" TEXT;

-- Existing runs: every stored finding counted as an alert.
UPDATE "EngineRun" SET "alertCount" = "findingsCount";

-- CreateTable
CREATE TABLE "TriageDecision" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "monitorId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT,
    "decision" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "TriageDecision_monitorId_fkey" FOREIGN KEY ("monitorId") REFERENCES "Monitor" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "TriageDecision_monitorId_scope_key_key" ON "TriageDecision"("monitorId", "scope", "key");
