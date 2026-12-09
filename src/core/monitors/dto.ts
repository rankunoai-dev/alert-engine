import type { Monitor } from "@prisma/client";

/** A monitor with its JSON columns parsed. Safe to send to the browser. */
export interface MonitorDTO {
  id: string;
  engineSlug: string;
  clientName: string;
  label: string | null;
  cronExpr: string;
  timezone: string;
  recipientEmails: string[];
  isEnabled: boolean;
  /** False only for monitors created before passwords existed. The hash itself never leaves the server. */
  hasPassword: boolean;
  config: Record<string, unknown>;
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function toMonitorDTO(row: Monitor): MonitorDTO {
  return {
    id: row.id,
    engineSlug: row.engineSlug,
    clientName: row.clientName,
    label: row.label,
    cronExpr: row.cronExpr,
    timezone: row.timezone,
    recipientEmails: parseJson<string[]>(row.recipientEmails, []),
    isEnabled: row.isEnabled,
    hasPassword: Boolean(row.passwordHash),
    config: parseJson<Record<string, unknown>>(row.configJson, {}),
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
