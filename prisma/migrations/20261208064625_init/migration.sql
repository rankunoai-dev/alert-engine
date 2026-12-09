-- CreateTable
CREATE TABLE "Monitor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "engineSlug" TEXT NOT NULL,
    "clientName" TEXT NOT NULL,
    "label" TEXT,
    "cronExpr" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "recipientEmails" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "configJson" TEXT NOT NULL,
    "lastRunAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "EngineRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "monitorId" TEXT NOT NULL,
    "engineSlug" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "triggeredBy" TEXT NOT NULL,
    "traceId" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME,
    "apiCalls" INTEGER NOT NULL DEFAULT 0,
    "itemsChecked" INTEGER NOT NULL DEFAULT 0,
    "findingsCount" INTEGER NOT NULL DEFAULT 0,
    "newFindingsCount" INTEGER NOT NULL DEFAULT 0,
    "statsJson" TEXT NOT NULL DEFAULT '{}',
    "warningsJson" TEXT NOT NULL DEFAULT '[]',
    "emailSent" BOOLEAN NOT NULL DEFAULT false,
    "emailError" TEXT,
    "errorMessage" TEXT,
    CONSTRAINT "EngineRun_monitorId_fkey" FOREIGN KEY ("monitorId") REFERENCES "Monitor" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Finding" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "runId" TEXT NOT NULL,
    "monitorId" TEXT NOT NULL,
    "engineSlug" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "findingType" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "url" TEXT,
    "dataJson" TEXT NOT NULL DEFAULT '{}',
    "isNew" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Finding_runId_fkey" FOREIGN KEY ("runId") REFERENCES "EngineRun" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Finding_monitorId_fkey" FOREIGN KEY ("monitorId") REFERENCES "Monitor" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "Monitor_engineSlug_idx" ON "Monitor"("engineSlug");

-- CreateIndex
CREATE INDEX "EngineRun_monitorId_startedAt_idx" ON "EngineRun"("monitorId", "startedAt");

-- CreateIndex
CREATE INDEX "EngineRun_status_idx" ON "EngineRun"("status");

-- CreateIndex
CREATE INDEX "Finding_runId_idx" ON "Finding"("runId");

-- CreateIndex
CREATE INDEX "Finding_monitorId_fingerprint_idx" ON "Finding"("monitorId", "fingerprint");
