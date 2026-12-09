import { z } from "zod";
import cron from "node-cron";
import { PASSWORD_MIN_LENGTH } from "./password";

/**
 * Validation for the engine-independent part of a monitor. The engine-specific
 * `config` object is validated separately by the engine's own schema.
 */
export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const cronExpr = z
  .string()
  .trim()
  .refine((v) => v.split(/\s+/).length === 5, "Use a 5-field cron expression: minute hour day-of-month month day-of-week")
  .refine((v) => cron.validate(v), "Invalid cron expression");

const recipients = z
  .array(z.string().trim().toLowerCase().email("Invalid email address"))
  .min(1, "Add at least one recipient")
  .max(50, "At most 50 recipients")
  .transform((list) => [...new Set(list)]);

/** Not trimmed: spaces are allowed in passwords. */
export const passwordSchema = z
  .string({ required_error: "Set a password" })
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(200, "At most 200 characters");

const fields = {
  clientName: z.string().trim().min(1, "Client name is required").max(120),
  label: z
    .string()
    .trim()
    .max(120)
    .nullish()
    .transform((v) => v || null),
  cronExpr,
  timezone: z.string().trim().refine(isValidTimezone, "Unknown timezone"),
  recipientEmails: recipients,
  isEnabled: z.boolean(),
  config: z.record(z.unknown()),
};

export const createMonitorSchema = z.object({
  engineSlug: z.string().min(1, "Choose an alert engine"),
  ...fields,
  isEnabled: fields.isEnabled.default(true),
  password: passwordSchema,
});

/**
 * The engine cannot change after creation: its config shape is tied to it.
 * The current password is checked separately, before this schema runs.
 */
export const updateMonitorSchema = z
  .object(fields)
  .partial()
  .extend({ currentPassword: z.string().optional(), newPassword: passwordSchema.optional() });

export type CreateMonitorInput = z.infer<typeof createMonitorSchema>;
export type UpdateMonitorInput = z.infer<typeof updateMonitorSchema>;

/** Flattens zod issues to { "config.queries": "message" } for form display. */
export function fieldErrors(error: z.ZodError, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = [prefix, ...issue.path.map(String)].filter(Boolean).join(".") || "_form";
    // Collapse array indexes ("recipientEmails.2") onto the field itself.
    const field = key.replace(/\.\d+$/, "");
    out[field] ??= issue.message;
  }
  return out;
}
