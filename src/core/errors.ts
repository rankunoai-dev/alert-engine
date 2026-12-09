/**
 * Error hierarchy. Every error raised by the platform or an engine extends
 * AlertError so API routes can map it to an HTTP status and a safe message.
 */
export class AlertError extends Error {
  // Explicit names: class names are minified in production builds.
  override name = "AlertError";
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, opts: { status?: number; code?: string; details?: unknown; cause?: unknown } = {}) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.status = opts.status ?? 500;
    this.code = opts.code ?? "internal_error";
    this.details = opts.details;
  }
}

export class ValidationError extends AlertError {
  override name = "ValidationError";
  constructor(message: string, details?: unknown) {
    super(message, { status: 400, code: "validation_error", details });
  }
}

export class NotFoundError extends AlertError {
  override name = "NotFoundError";
  constructor(what: string) {
    super(`${what} not found`, { status: 404, code: "not_found" });
  }
}

/** Wrong password, or too many wrong passwords (status 429). */
export class ForbiddenError extends AlertError {
  override name = "ForbiddenError";
  constructor(message: string, opts: { status?: number; details?: unknown } = {}) {
    super(message, { status: opts.status ?? 403, code: opts.status === 429 ? "too_many_attempts" : "forbidden", details: opts.details });
  }
}

export class ConflictError extends AlertError {
  override name = "ConflictError";
  constructor(message: string) {
    super(message, { status: 409, code: "conflict" });
  }
}

/** Missing credentials or settings an engine or channel needs. */
export class ConfigurationError extends AlertError {
  override name = "ConfigurationError";
  constructor(message: string) {
    super(message, { status: 503, code: "not_configured" });
  }
}

/** An upstream API (Serper, SMTP, …) failed. */
export class IntegrationError extends AlertError {
  override name = "IntegrationError";
  readonly retryable: boolean;
  constructor(message: string, opts: { retryable?: boolean; cause?: unknown } = {}) {
    super(message, { status: 502, code: "integration_error", cause: opts.cause });
    this.retryable = opts.retryable ?? false;
  }
}

/** A cost or volume guard stopped the work. */
export class BudgetExceededError extends AlertError {
  override name = "BudgetExceededError";
  constructor(message: string) {
    super(message, { status: 429, code: "budget_exceeded" });
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
