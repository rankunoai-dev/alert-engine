import { z } from "zod";

/**
 * Typed, validated application settings. All environment access goes through
 * getSettings(); modules must not read process.env directly.
 */
const boolFromEnv = (fallback: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === "" ? fallback : ["1", "true", "yes", "on"].includes(v.toLowerCase())));

const optionalString = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

const settingsSchema = z.object({
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  SCHEDULER_ENABLED: boolFromEnv(true),
  RUN_TIMEOUT_MS: z.coerce.number().int().min(10_000).default(600_000),
  BASIC_AUTH_USER: optionalString,
  BASIC_AUTH_PASS: optionalString,
  // Needed to approve new monitors and to start manual runs. Unset = nothing can be approved or run by hand.
  ADMIN_PASSWORD: optionalString,

  SERPER_API_KEY: optionalString,
  SERPER_MAX_CALLS_PER_RUN: z.coerce.number().int().min(1).max(1000).default(60),

  // Optional AI review of external SERP results (Claude API).
  ANTHROPIC_API_KEY: optionalString,
  AI_TRIAGE_MODEL: z.string().trim().min(1).default("claude-opus-5-5"),
  AI_TRIAGE_MAX_RESULTS: z.coerce.number().int().min(1).max(500).default(150),

  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: boolFromEnv(false),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,
  SMTP_FROM: optionalString,
});

export type Settings = z.infer<typeof settingsSchema>;

let cached: Settings | undefined;

export function getSettings(): Settings {
  if (!cached) {
    const parsed = settingsSchema.safeParse(process.env);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid environment configuration: ${detail}`);
    }
    cached = parsed.data;
  }
  return cached;
}

/** Test helper: forget cached settings so a changed process.env is re-read. */
export function resetSettingsCache(): void {
  cached = undefined;
}
