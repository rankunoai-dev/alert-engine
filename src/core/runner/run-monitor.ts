import { randomUUID } from "node:crypto";
import { getSettings } from "@/core/config/env";
import { db } from "@/core/db";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError, errorMessage } from "@/core/errors";
import { createLogger, type Logger } from "@/core/logger";
import { toMonitorDTO, type MonitorDTO } from "@/core/monitors/dto";
import { applyDecisions, listDecisions } from "@/core/triage";
import { getEngine } from "@/engines/registry";
import { isAlerting, type AlertEngine, type EngineResult, type RenderedEmail, type ReportFinding, type RunReport, type RunStatus, type RunTrigger, type StatLine } from "@/engines/types";
import { renderGenericEmail } from "@/notifications/email/generic-template";
import { sendEmail } from "@/notifications/mailer";
import { annotateFindings } from "./diff";
import { release, tryAcquire } from "./locks";

/**
 * The engine-agnostic run pipeline:
 *   lock → create run row → engine.execute (with timeout) → apply the
 *   monitor's triage decisions → New/Recurring diff → save findings
 *   → render email → ALWAYS send email → record delivery.
 */

export interface StartRunOptions {
  trigger: RunTrigger;
  /** Manual test runs may skip the email. Scheduled runs always send. */
  sendEmail?: boolean;
}

export interface RunOutcome {
  runId: string;
  status: Exclude<RunStatus, "running">;
  findingsCount: number;
  newFindingsCount: number;
  emailSent: boolean;
  emailError?: string;
}

export interface StartedRun {
  runId: string;
  /** Resolves when the run (including the email) has finished. Never rejects. */
  completion: Promise<RunOutcome>;
}

export async function startMonitorRun(monitorId: string, opts: StartRunOptions): Promise<StartedRun> {
  const row = await db.monitor.findUnique({ where: { id: monitorId } });
  if (!row) throw new NotFoundError("Monitor");
  const monitor = toMonitorDTO(row);
  // Checked for every trigger, not only in the API: an unapproved monitor never runs.
  if (!monitor.isApproved) throw new ForbiddenError("This monitor is waiting for admin approval and cannot run yet.");
  const engine = getEngine(monitor.engineSlug);

  if (!tryAcquire(monitorId)) throw new ConflictError("A run is already in progress for this monitor");
  try {
    // Another process may be running it too; ignore rows older than the timeout window (stale).
    const staleBefore = new Date(Date.now() - 2 * getSettings().RUN_TIMEOUT_MS);
    const active = await db.engineRun.findFirst({ where: { monitorId, status: "running", startedAt: { gt: staleBefore } } });
    if (active) throw new ConflictError("A run is already in progress for this monitor");

    const traceId = randomUUID();
    const run = await db.engineRun.create({
      data: { monitorId, engineSlug: engine.meta.slug, status: "running", triggeredBy: opts.trigger, traceId },
    });
    const completion = executeRun({
      monitor,
      engine,
      runId: run.id,
      traceId,
      startedAt: run.startedAt,
      trigger: opts.trigger,
      sendEmail: opts.trigger === "cron" || opts.sendEmail !== false,
    }).finally(() => release(monitorId));
    return { runId: run.id, completion };
  } catch (err) {
    release(monitorId);
    throw err;
  }
}

interface RunContext {
  monitor: MonitorDTO;
  engine: AlertEngine<unknown>;
  runId: string;
  traceId: string;
  startedAt: Date;
  trigger: RunTrigger;
  sendEmail: boolean;
}

async function executeRun(ctx: RunContext): Promise<RunOutcome> {
  const logger = createLogger("runner", { traceId: ctx.traceId, runId: ctx.runId, monitorId: ctx.monitor.id, engine: ctx.engine.meta.slug });
  logger.info("run started", { trigger: ctx.trigger });

  try {
    const { result, error } = await runEngine(ctx, logger);
    const finishedAt = new Date();
    const status: RunOutcome["status"] = !result ? "failed" : result.warnings.length ? "partial" : "success";
    const triaged = result ? applyDecisions(result.findings, await listDecisions(ctx.monitor.id)) : { kept: [], suppressed: 0 };
    const findings = annotateFindings(triaged.kept, await previousFingerprints(ctx), ctx.engine.findingTypes);
    const newCount = findings.filter((f) => f.isNew).length;
    const alertCount = findings.filter(isAlerting).length;

    await db.$transaction([
      db.finding.createMany({
        data: findings.map((f) => ({
          runId: ctx.runId,
          monitorId: ctx.monitor.id,
          engineSlug: ctx.engine.meta.slug,
          fingerprint: f.fingerprint,
          findingType: f.type,
          severity: f.severity,
          title: f.title.slice(0, 500),
          url: f.url ?? null,
          groupKey: f.groupKey ?? null,
          dataJson: JSON.stringify(f.data),
          isNew: f.isNew,
        })),
      }),
      db.engineRun.update({
        where: { id: ctx.runId },
        data: {
          status,
          finishedAt,
          apiCalls: result?.apiCalls ?? 0,
          itemsChecked: result?.itemsChecked ?? 0,
          findingsCount: findings.length,
          newFindingsCount: newCount,
          alertCount,
          suppressedCount: triaged.suppressed,
          statsJson: JSON.stringify(result?.stats ?? {}),
          warningsJson: JSON.stringify(result?.warnings ?? []),
          errorMessage: error ?? null,
        },
      }),
      db.monitor.update({ where: { id: ctx.monitor.id }, data: { lastRunAt: finishedAt } }),
    ]);
    logger.info("run finished", {
      status,
      findings: findings.length,
      alerts: alertCount,
      suppressed: triaged.suppressed,
      newFindings: newCount,
      apiCalls: result?.apiCalls ?? 0,
    });

    const report = buildReport(ctx, { status, finishedAt, result, findings, error, suppressedCount: triaged.suppressed });
    const delivery = await deliver(ctx, report, logger);
    await db.engineRun.update({ where: { id: ctx.runId }, data: { emailSent: delivery.sent, emailError: delivery.error ?? null } });

    return { runId: ctx.runId, status, findingsCount: findings.length, newFindingsCount: newCount, emailSent: delivery.sent, emailError: delivery.error };
  } catch (err) {
    // Saving failed: never leave the run stuck in "running".
    const message = `Internal error while saving the run: ${errorMessage(err)}`;
    logger.error("run pipeline crashed", { error: err });
    await db.engineRun
      .update({ where: { id: ctx.runId }, data: { status: "failed", finishedAt: new Date(), errorMessage: message } })
      .catch((e) => logger.error("could not mark run failed", { error: e }));
    return { runId: ctx.runId, status: "failed", findingsCount: 0, newFindingsCount: 0, emailSent: false, emailError: message };
  }
}

async function runEngine(ctx: RunContext, logger: Logger): Promise<{ result?: EngineResult; error?: string }> {
  const controller = new AbortController();
  const timeoutMs = getSettings().RUN_TIMEOUT_MS;
  const timer = setTimeout(() => controller.abort(new Error(`Run timed out after ${Math.round(timeoutMs / 1000)}s`)), timeoutMs);
  try {
    const parsed = ctx.engine.configSchema.safeParse(ctx.monitor.config);
    if (!parsed.success) {
      throw new ValidationError(`Monitor settings are invalid: ${parsed.error.issues.map((i) => i.message).join("; ")}`);
    }
    const result = await ctx.engine.execute({
      config: parsed.data,
      monitor: { id: ctx.monitor.id, clientName: ctx.monitor.clientName, label: ctx.monitor.label },
      logger,
      signal: controller.signal,
      traceId: ctx.traceId,
    });
    return { result };
  } catch (err) {
    logger.error("engine failed", { error: err });
    return { error: errorMessage(err) };
  } finally {
    clearTimeout(timer);
  }
}

/** Fingerprints from the monitor's last completed (success or partial) run. */
async function previousFingerprints(ctx: RunContext): Promise<Set<string>> {
  const prev = await db.engineRun.findFirst({
    where: { monitorId: ctx.monitor.id, id: { not: ctx.runId }, status: { in: ["success", "partial"] } },
    orderBy: { startedAt: "desc" },
    select: { id: true },
  });
  if (!prev) return new Set();
  const rows = await db.finding.findMany({ where: { runId: prev.id }, select: { fingerprint: true } });
  return new Set(rows.map((r) => r.fingerprint));
}

function statLines(engine: AlertEngine<unknown>, stats: Record<string, unknown>): StatLine[] {
  if (engine.summarizeStats) return engine.summarizeStats(stats);
  return Object.entries(stats)
    .filter(([, v]) => ["string", "number", "boolean"].includes(typeof v))
    .map(([label, value]) => ({ label, value: String(value) }));
}

function buildReport(
  ctx: RunContext,
  r: { status: RunOutcome["status"]; finishedAt: Date; result?: EngineResult; findings: ReportFinding[]; error?: string; suppressedCount: number },
): RunReport {
  const stats = r.result?.stats ?? {};
  return {
    engine: ctx.engine.meta,
    findingTypes: ctx.engine.findingTypes,
    findingColumns: ctx.engine.findingColumns,
    monitor: { id: ctx.monitor.id, clientName: ctx.monitor.clientName, label: ctx.monitor.label, timezone: ctx.monitor.timezone },
    run: { id: ctx.runId, status: r.status, trigger: ctx.trigger, startedAt: ctx.startedAt, finishedAt: r.finishedAt, traceId: ctx.traceId },
    findings: r.findings,
    suppressedCount: r.suppressedCount,
    apiCalls: r.result?.apiCalls ?? 0,
    itemsChecked: r.result?.itemsChecked ?? 0,
    stats,
    statLines: statLines(ctx.engine, stats),
    warnings: r.result?.warnings ?? [],
    errorMessage: r.error,
    dashboardUrl: `${getSettings().APP_BASE_URL.replace(/\/$/, "")}/monitors/${ctx.monitor.id}?run=${ctx.runId}`,
  };
}

function renderEmail(engine: AlertEngine<unknown>, report: RunReport, logger: Logger): RenderedEmail {
  if (engine.renderEmail) {
    try {
      return engine.renderEmail(report);
    } catch (err) {
      logger.error("engine email template failed; using generic template", { error: err });
    }
  }
  return renderGenericEmail(report);
}

async function deliver(ctx: RunContext, report: RunReport, logger: Logger): Promise<{ sent: boolean; error?: string }> {
  if (!ctx.sendEmail) return { sent: false, error: "Email skipped: manual test run" };
  const email = renderEmail(ctx.engine, report, logger);
  const result = await sendEmail({ to: ctx.monitor.recipientEmails, ...email });
  if (result.sent) logger.info("email sent", { subject: email.subject, recipients: ctx.monitor.recipientEmails.length });
  else logger.warn("email not sent", { error: result.error });
  return result;
}
