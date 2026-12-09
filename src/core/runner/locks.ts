/**
 * In-process guard so one monitor never runs twice at the same time (a cron
 * tick landing during a manual run, a double-clicked "Run now", …).
 */
const globalForLocks = globalThis as unknown as { __alertRunLocks?: Set<string> };
const locks = (globalForLocks.__alertRunLocks ??= new Set<string>());

export function tryAcquire(monitorId: string): boolean {
  if (locks.has(monitorId)) return false;
  locks.add(monitorId);
  return true;
}

export function release(monitorId: string): void {
  locks.delete(monitorId);
}

export function isLocked(monitorId: string): boolean {
  return locks.has(monitorId);
}
