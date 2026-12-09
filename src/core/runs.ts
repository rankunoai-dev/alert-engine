import type { EngineRun, Finding } from "@prisma/client";
import { db } from "@/core/db";
import { NotFoundError } from "@/core/errors";
import { parseJson } from "@/core/monitors/dto";
import { severityRank } from "@/engines/types";

/** Read-side helpers for runs and findings, shared by pages and API routes. */
export interface RunDTO {
  id: string;
  monitorId: string;
  engineSlug: string;
  status: string;
  triggeredBy: string;
  traceId: string;
  startedAt: string;
  finishedAt: string | null;
  apiCalls: number;
  itemsChecked: number;
  findingsCount: number;
  newFindingsCount: number;
  alertCount: number;
  suppressedCount: number;
  stats: Record<string, unknown>;
  warnings: string[];
  emailSent: boolean;
  emailError: string | null;
  errorMessage: string | null;
}

export interface FindingDTO {
  id: string;
  fingerprint: string;
  groupKey: string | null;
  findingType: string;
  severity: string;
  title: string;
  url: string | null;
  data: Record<string, unknown>;
  isNew: boolean;
}

export function toRunDTO(r: EngineRun): RunDTO {
  return {
    id: r.id,
    monitorId: r.monitorId,
    engineSlug: r.engineSlug,
    status: r.status,
    triggeredBy: r.triggeredBy,
    traceId: r.traceId,
    startedAt: r.startedAt.toISOString(),
    finishedAt: r.finishedAt?.toISOString() ?? null,
    apiCalls: r.apiCalls,
    itemsChecked: r.itemsChecked,
    findingsCount: r.findingsCount,
    newFindingsCount: r.newFindingsCount,
    alertCount: r.alertCount,
    suppressedCount: r.suppressedCount,
    stats: parseJson(r.statsJson, {}),
    warnings: parseJson(r.warningsJson, []),
    emailSent: r.emailSent,
    emailError: r.emailError,
    errorMessage: r.errorMessage,
  };
}

export function toFindingDTO(f: Finding): FindingDTO {
  return {
    id: f.id,
    fingerprint: f.fingerprint,
    groupKey: f.groupKey,
    findingType: f.findingType,
    severity: f.severity,
    title: f.title,
    url: f.url,
    data: parseJson(f.dataJson, {}),
    isNew: f.isNew,
  };
}

export async function listRuns(opts: { monitorId?: string; take?: number } = {}): Promise<RunDTO[]> {
  const rows = await db.engineRun.findMany({
    where: opts.monitorId ? { monitorId: opts.monitorId } : undefined,
    orderBy: { startedAt: "desc" },
    take: opts.take ?? 25,
  });
  return rows.map(toRunDTO);
}

export async function getRunWithFindings(runId: string): Promise<{ run: RunDTO; findings: FindingDTO[] }> {
  const run = await db.engineRun.findUnique({ where: { id: runId } });
  if (!run) throw new NotFoundError("Run");
  const rows = await db.finding.findMany({ where: { runId }, orderBy: { createdAt: "asc" } });
  // Most severe first, then New before Recurring (severity is not alphabetical).
  const findings = rows
    .map(toFindingDTO)
    .sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || Number(b.isNew) - Number(a.isNew));
  return { run: toRunDTO(run), findings };
}
