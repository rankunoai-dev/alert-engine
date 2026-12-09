import { createHash, timingSafeEqual } from "node:crypto";
import { getSettings } from "@/core/config/env";
import { ConfigurationError, ForbiddenError } from "@/core/errors";
import { clearFailures, lockedForMinutes, recordFailure } from "@/core/monitors/password";

/**
 * The admin password (ADMIN_PASSWORD) guards what spends money or emails
 * clients: approving a new monitor, and starting a manual run. If it is not
 * set, those actions are refused rather than left open.
 *
 * Wrong guesses share the monitor-password lockout: 5 wrong in 15 minutes
 * locks admin actions until the window ends.
 */
const LOCK_KEY = "__admin__";
export const ADMIN_PASSWORD_MIN_LENGTH = 8;

const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();

export function adminPasswordStatus(): { ok: boolean; message: string } {
  const pw = getSettings().ADMIN_PASSWORD;
  if (!pw) return { ok: false, message: "Set ADMIN_PASSWORD: until then no monitor can be approved or run manually" };
  if (pw.length < ADMIN_PASSWORD_MIN_LENGTH) return { ok: false, message: `ADMIN_PASSWORD must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters` };
  return { ok: true, message: "ADMIN_PASSWORD is set" };
}

export function verifyAdminPassword(password: unknown, field = "adminPassword"): void {
  const status = adminPasswordStatus();
  if (!status.ok) throw new ConfigurationError(`Admin approval is not set up: ${status.message}.`);

  const minutes = lockedForMinutes(LOCK_KEY);
  if (minutes > 0) throw new ForbiddenError(`Too many wrong admin passwords. Try again in ${minutes} minute(s).`, { status: 429 });
  if (typeof password !== "string" || password === "") {
    throw new ForbiddenError("Enter the admin password", { details: { fieldErrors: { [field]: "Admin password is required" } } });
  }
  // Compare fixed-length digests so the check takes the same time whatever was typed.
  if (!timingSafeEqual(digest(password), digest(getSettings().ADMIN_PASSWORD!))) {
    recordFailure(LOCK_KEY);
    throw new ForbiddenError("Incorrect admin password", { details: { fieldErrors: { [field]: "Incorrect admin password" } } });
  }
  clearFailures(LOCK_KEY);
}
