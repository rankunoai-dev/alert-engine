import type { z } from "zod";
import { verifyAdminPassword } from "@/core/admin";
import { db } from "@/core/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/core/errors";
import { refreshMonitorSchedule, unscheduleMonitor } from "@/core/scheduler";
import type { AlertEngine } from "@/engines/types";
import { findEngine, getEngine } from "@/engines/registry";
import { toMonitorDTO, type MonitorDTO } from "./dto";
import { clearFailures, hashPassword, lockedForMinutes, recordFailure, verifyPassword } from "./password";
import { createMonitorSchema, fieldErrors, updateMonitorSchema } from "./schema";

/**
 * Monitor CRUD. All writes validate the common fields and the engine config,
 * store the normalised config, and keep the scheduler in sync. Edits and
 * deletes need the monitor's password.
 */

/**
 * Validates the common fields and the engine config together, so the form can
 * show every problem at once. Throws a ValidationError with all field errors.
 */
function validateAll<T>(
  common: z.SafeParseReturnType<unknown, T>,
  engine: AlertEngine<unknown> | undefined,
  config: unknown,
): { data: T; config: unknown } {
  const errors: Record<string, string> = common.success ? {} : fieldErrors(common.error);
  let parsedConfig: unknown;
  if (engine && config !== undefined) {
    const res = engine.configSchema.safeParse(config);
    if (res.success) {
      parsedConfig = res.data;
      for (const [key, message] of Object.entries(engine.validateConfig?.(res.data) ?? {})) errors[`config.${key}`] = message;
    } else Object.assign(errors, fieldErrors(res.error, "config"));
  }
  if (!common.success || Object.keys(errors).length) {
    throw new ValidationError("Please fix the highlighted fields", { fieldErrors: errors });
  }
  return { data: common.data, config: parsedConfig };
}

function field(input: unknown, key: string): unknown {
  return input && typeof input === "object" ? (input as Record<string, unknown>)[key] : undefined;
}

/**
 * Throws unless `password` is the monitor's password. `field` names the form
 * field the error is shown on. Monitors created before passwords existed have
 * no hash and pass; updateMonitor makes their first edit set one.
 */
async function assertPassword(row: { id: string; passwordHash: string | null }, password: unknown, field: string) {
  if (!row.passwordHash) return;
  const minutes = lockedForMinutes(row.id);
  if (minutes > 0) {
    throw new ForbiddenError(`Too many wrong passwords. Try again in ${minutes} minute(s).`, { status: 429 });
  }
  if (typeof password !== "string" || password === "") {
    throw new ForbiddenError("Enter the monitor password", { details: { fieldErrors: { [field]: "Password is required" } } });
  }
  if (!(await verifyPassword(password, row.passwordHash))) {
    recordFailure(row.id);
    throw new ForbiddenError("Incorrect password", { details: { fieldErrors: { [field]: "Incorrect password" } } });
  }
  clearFailures(row.id);
}

/** For other features guarded by the monitor password (e.g. triage decisions). */
export async function verifyMonitorPassword(monitorId: string, password: unknown, field = "password"): Promise<void> {
  await assertPassword(await getRow(monitorId), password, field);
}

async function getRow(id: string) {
  const row = await db.monitor.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Monitor");
  return row;
}

export async function listMonitors(): Promise<MonitorDTO[]> {
  const rows = await db.monitor.findMany({ orderBy: [{ clientName: "asc" }, { createdAt: "asc" }] });
  return rows.map(toMonitorDTO);
}

export async function getMonitor(id: string): Promise<MonitorDTO> {
  const row = await db.monitor.findUnique({ where: { id } });
  if (!row) throw new NotFoundError("Monitor");
  return toMonitorDTO(row);
}

export async function createMonitor(input: unknown): Promise<MonitorDTO> {
  const engine = findEngine(String(field(input, "engineSlug") ?? ""));
  if (!engine) throw new ValidationError("Invalid monitor", { fieldErrors: { engineSlug: "Unknown alert engine" } });
  const { data, config } = validateAll(createMonitorSchema.safeParse(input), engine, field(input, "config") ?? {});

  const row = await db.monitor.create({
    data: {
      engineSlug: data.engineSlug,
      clientName: data.clientName,
      label: data.label,
      cronExpr: data.cronExpr,
      timezone: data.timezone,
      recipientEmails: JSON.stringify(data.recipientEmails),
      isEnabled: data.isEnabled,
      configJson: JSON.stringify(config),
      passwordHash: await hashPassword(data.password),
    },
  });
  await refreshMonitorSchedule(row.id);
  return toMonitorDTO(row);
}

/**
 * Body: any monitor fields to change, plus `currentPassword` (required) and an
 * optional `newPassword`. A monitor without a password must be given one.
 */
export async function updateMonitor(id: string, input: unknown): Promise<MonitorDTO> {
  const existing = await getRow(id);
  await assertPassword(existing, field(input, "currentPassword"), "currentPassword");

  const rawConfig = field(input, "config");
  const { data, config } = validateAll(updateMonitorSchema.safeParse(input), getEngine(existing.engineSlug), rawConfig);
  if (!existing.passwordHash && !data.newPassword) {
    throw new ValidationError("This monitor has no password yet. Set one to save changes.", {
      fieldErrors: { newPassword: "Set a password for this monitor" },
    });
  }
  const configJson = rawConfig === undefined ? undefined : JSON.stringify(config);

  const row = await db.monitor.update({
    where: { id },
    data: {
      clientName: data.clientName,
      label: data.label,
      cronExpr: data.cronExpr,
      timezone: data.timezone,
      recipientEmails: data.recipientEmails ? JSON.stringify(data.recipientEmails) : undefined,
      isEnabled: data.isEnabled,
      configJson,
      passwordHash: data.newPassword ? await hashPassword(data.newPassword) : undefined,
    },
  });
  await refreshMonitorSchedule(id);
  return toMonitorDTO(row);
}

export async function deleteMonitor(id: string, password: unknown): Promise<void> {
  await assertPassword(await getRow(id), password, "password");
  unscheduleMonitor(id);
  await db.monitor.delete({ where: { id } });
}

/** Admin approval: the monitor starts running on its schedule and can be run manually. */
export async function approveMonitor(id: string, adminPassword: unknown): Promise<MonitorDTO> {
  await getRow(id);
  verifyAdminPassword(adminPassword);
  const row = await db.monitor.update({ where: { id }, data: { approvedAt: new Date() } });
  await refreshMonitorSchedule(id);
  return toMonitorDTO(row);
}
