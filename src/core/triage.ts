import { z } from "zod";
import { db } from "@/core/db";
import { NotFoundError, ValidationError } from "@/core/errors";
import { verifyMonitorPassword } from "@/core/monitors/service";
import { fieldErrors } from "@/core/monitors/schema";
import type { RawFinding } from "@/engines/types";

/**
 * Triage decisions: a person marks a finding (or its whole group, e.g. every
 * result from gartner.com) as Approved, Ignored or a Confirmed threat. The
 * runner applies them to every later run, so a false alarm never repeats and
 * a confirmed threat is always Critical. Changing them needs the monitor
 * password, because hiding findings changes what clients are alerted about.
 */
export type Decision = "approved" | "ignored" | "threat";
export type DecisionScope = "group" | "finding";

export interface DecisionDTO {
  id: string;
  scope: DecisionScope;
  key: string;
  label: string | null;
  decision: Decision;
  note: string | null;
  createdAt: string;
}

const decisionInput = z.object({
  scope: z.enum(["group", "finding"]),
  key: z.string().trim().min(1).max(600),
  label: z.string().trim().max(300).nullish(),
  decision: z.enum(["approved", "ignored", "threat"]),
  note: z.string().trim().max(500).nullish(),
});

function toDTO(r: { id: string; scope: string; key: string; label: string | null; decision: string; note: string | null; createdAt: Date }): DecisionDTO {
  return {
    id: r.id,
    scope: r.scope as DecisionScope,
    key: r.key,
    label: r.label,
    decision: r.decision as Decision,
    note: r.note,
    createdAt: r.createdAt.toISOString(),
  };
}

export async function listDecisions(monitorId: string): Promise<DecisionDTO[]> {
  const rows = await db.triageDecision.findMany({ where: { monitorId }, orderBy: { createdAt: "desc" } });
  return rows.map(toDTO);
}

/** Creates or replaces the decision for (scope, key). Body also carries `password`. */
export async function setDecision(monitorId: string, input: unknown): Promise<DecisionDTO> {
  const password = input && typeof input === "object" ? (input as { password?: unknown }).password : undefined;
  await verifyMonitorPassword(monitorId, password);
  const parsed = decisionInput.safeParse(input);
  if (!parsed.success) throw new ValidationError("Invalid decision", { fieldErrors: fieldErrors(parsed.error) });
  const { scope, key, label, decision, note } = parsed.data;
  const row = await db.triageDecision.upsert({
    where: { monitorId_scope_key: { monitorId, scope, key } },
    create: { monitorId, scope, key, label: label ?? null, decision, note: note ?? null },
    update: { label: label ?? null, decision, note: note ?? null },
  });
  return toDTO(row);
}

export async function deleteDecision(monitorId: string, decisionId: string, password: unknown): Promise<void> {
  await verifyMonitorPassword(monitorId, password);
  const row = await db.triageDecision.findFirst({ where: { id: decisionId, monitorId } });
  if (!row) throw new NotFoundError("Decision");
  await db.triageDecision.delete({ where: { id: decisionId } });
}

/** The decision that applies to a finding: a per-finding one wins over its group's. */
export function decisionFor(
  finding: { fingerprint: string; groupKey?: string | null },
  decisions: readonly Pick<DecisionDTO, "scope" | "key" | "decision">[],
): Decision | undefined {
  const own = decisions.find((d) => d.scope === "finding" && d.key === finding.fingerprint);
  if (own) return own.decision;
  if (!finding.groupKey) return undefined;
  return decisions.find((d) => d.scope === "group" && d.key === finding.groupKey)?.decision;
}

/**
 * Applies decisions to an engine's findings: approved / ignored ones are
 * removed, confirmed threats become Critical and are marked as confirmed.
 */
export function applyDecisions(
  findings: RawFinding[],
  decisions: readonly Pick<DecisionDTO, "scope" | "key" | "decision">[],
): { kept: RawFinding[]; suppressed: number } {
  if (!decisions.length) return { kept: findings, suppressed: 0 };
  const kept: RawFinding[] = [];
  let suppressed = 0;
  for (const f of findings) {
    const d = decisionFor(f, decisions);
    if (d === "approved" || d === "ignored") suppressed += 1;
    else if (d === "threat") kept.push({ ...f, severity: "critical", data: { ...f.data, confirmedThreat: true } });
    else kept.push(f);
  }
  return { kept, suppressed };
}
