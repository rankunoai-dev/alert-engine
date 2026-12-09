import cron, { type ScheduledTask } from "node-cron";
import { getSettings } from "@/core/config/env";
import { db } from "@/core/db";
import { ConflictError, errorMessage } from "@/core/errors";
import { createLogger } from "@/core/logger";
import { startMonitorRun } from "@/core/runner/run-monitor";

/**
 * Timezone-aware cron scheduler: one node-cron task per enabled monitor.
 *
 * State lives on globalThis because Next.js bundles the instrumentation hook
 * and the route handlers separately; both must see the same task map.
 * Only ONE process should run the scheduler (SCHEDULER_ENABLED).
 */
interface SchedulerState {
  started: boolean;
  tasks: Map<string, ScheduledTask>;
}

const globalForScheduler = globalThis as unknown as { __alertScheduler?: SchedulerState };
const state = (globalForScheduler.__alertScheduler ??= { started: false, tasks: new Map() });
const logger = createLogger("scheduler");

export async function startScheduler(): Promise<void> {
  if (state.started) return;
  if (!getSettings().SCHEDULER_ENABLED) {
    logger.info("scheduler disabled (SCHEDULER_ENABLED=false)");
    return;
  }
  state.started = true;

  // Runs left "running" by a crash or restart can never finish now.
  const stale = await db.engineRun.updateMany({
    where: { status: "running" },
    data: { status: "failed", finishedAt: new Date(), errorMessage: "Interrupted: the server stopped during this run" },
  });
  if (stale.count) logger.warn("marked interrupted runs as failed", { count: stale.count });

  const monitors = await db.monitor.findMany({ where: { isEnabled: true, approvedAt: { not: null } }, select: { id: true } });
  for (const m of monitors) await refreshMonitorSchedule(m.id);
  logger.info("scheduler started", { scheduled: state.tasks.size });
}

/** Re-reads one monitor and (re)schedules or unschedules it. Call after any change. */
export async function refreshMonitorSchedule(monitorId: string): Promise<void> {
  if (!state.started) return;
  unscheduleMonitor(monitorId);

  const m = await db.monitor.findUnique({ where: { id: monitorId } });
  if (!m || !m.isEnabled || !m.approvedAt) return;
  if (!cron.validate(m.cronExpr)) {
    logger.error("invalid cron expression; monitor not scheduled", { monitorId, cronExpr: m.cronExpr });
    return;
  }

  const task = cron.schedule(
    m.cronExpr,
    async () => {
      try {
        const { completion } = await startMonitorRun(monitorId, { trigger: "cron" });
        await completion;
      } catch (err) {
        if (err instanceof ConflictError) logger.warn("skipped scheduled run: previous run still active", { monitorId });
        else logger.error("scheduled run could not start", { monitorId, error: errorMessage(err) });
      }
    },
    { timezone: m.timezone, name: `monitor:${monitorId}`, noOverlap: true },
  );
  state.tasks.set(monitorId, task);
  logger.debug("monitor scheduled", { monitorId, cronExpr: m.cronExpr, timezone: m.timezone });
}

export function unscheduleMonitor(monitorId: string): void {
  const task = state.tasks.get(monitorId);
  if (!task) return;
  void task.destroy();
  state.tasks.delete(monitorId);
}

export function getNextRun(monitorId: string): Date | null {
  return state.tasks.get(monitorId)?.getNextRun() ?? null;
}

export function schedulerStatus() {
  return { enabled: getSettings().SCHEDULER_ENABLED, started: state.started, scheduledMonitors: state.tasks.size };
}
