import type { z } from "zod";
import type { Logger } from "@/core/logger";

/**
 * The contract every alert engine implements.
 *
 * The platform (runner, scheduler, database, UI, email) only ever talks to
 * engines through this interface. To add a new alert type, create a folder in
 * src/engines/<slug>/ that exports an AlertEngine and add it to registry.ts.
 * No changes to the database, API routes, scheduler or UI are needed:
 *   - the monitor form is generated from `configFields`
 *   - config is validated by `configSchema`
 *   - findings are stored generically and shown using `findingTypes` and
 *     `findingColumns`
 *   - emails use the shared generic template unless the engine provides
 *     `renderEmail`
 */
export interface AlertEngine<TConfig = unknown> {
  meta: EngineMeta;
  /** Validates (and fills defaults into) the monitor's engine config. */
  configSchema: z.ZodType<TConfig, z.ZodTypeDef, unknown>;
  /** Starting values for the "new monitor" form. Need not pass validation. */
  defaultConfig: Record<string, unknown>;
  /** Describes the engine's settings so the UI can render the form. */
  configFields: ConfigField[];
  /** Optional one-line explanation per form section (keyed by ConfigField.section). */
  configSections?: Record<string, string>;
  /** Every finding type the engine can emit, keyed by type id. */
  findingTypes: Record<string, FindingTypeMeta>;
  /** Extra columns read from Finding.data, shown in the UI and generic email. */
  findingColumns: FindingColumn[];
  /** Reports missing credentials etc. Shown on the dashboard and /api/health. */
  checkReadiness(): ReadinessCheck[];
  /** Worst-case upstream API calls for one run, shown before a run. */
  estimateApiCalls(config: TConfig): number;
  /** Does the work. Throw to fail the whole run; push to `warnings` for partial problems. */
  execute(ctx: EngineContext<TConfig>): Promise<EngineResult>;
  /** Optional: turn engine stats into readable lines for the UI and email. */
  summarizeStats?(stats: Record<string, unknown>): StatLine[];
  /**
   * Optional cross-field checks the schema cannot express (it must stay a
   * plain object so the form can be generated). Runs on save, after the
   * schema. Return { configKey: "message" } for each problem.
   */
  validateConfig?(config: TConfig): Record<string, string>;
  /** Optional: what one run will do, e.g. the exact searches. Shown on the monitor page. */
  plannedWork?(config: TConfig): { label: string; items: string[] }[];
  /** Optional engine-specific email. Falls back to the generic template. */
  renderEmail?(report: RunReport): RenderedEmail;
}

export interface StatLine {
  label: string;
  value: string;
}

export interface EngineMeta {
  slug: string;
  name: string;
  description: string;
  version: string;
  /** Short noun for findings in subjects and headings, e.g. "Polluting URL". */
  findingNoun: { singular: string; plural: string };
}

export type ConfigField =
  | (BaseField & { type: "text"; placeholder?: string })
  | (BaseField & { type: "textarea"; placeholder?: string })
  | (BaseField & { type: "list"; placeholder?: string })
  | (BaseField & { type: "number"; min?: number; max?: number })
  | (BaseField & { type: "boolean" })
  | (BaseField & { type: "select"; options: { value: string; label: string }[] });

interface BaseField {
  /** Key in the config object. */
  key: string;
  label: string;
  help?: string;
  required?: boolean;
  /** Optional heading to group fields in the form. */
  section?: string;
  /**
   * Longer "how to fill this" guidance, shown in a collapsible panel under
   * the field. Plain text; blank lines separate paragraphs.
   */
  guide?: string;
  /** A worked example value (same shape as the config value), with a "use this" button. */
  example?: unknown;
  /** Whose example it is, e.g. "GEP". */
  exampleLabel?: string;
}

/**
 * Platform severity levels, most severe first. "info" findings are recorded
 * and shown, but never make a run an ALERT on their own.
 */
export type Severity = "critical" | "high" | "warning" | "info";

export const SEVERITY_ORDER: Severity[] = ["critical", "high", "warning", "info"];

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  warning: "Medium",
  info: "Low",
};

export function severityRank(s: string): number {
  const i = SEVERITY_ORDER.indexOf(s as Severity);
  return i === -1 ? SEVERITY_ORDER.length : i;
}

export const isAlerting = (f: { severity: string }) => f.severity !== "info";

export interface FindingTypeMeta {
  label: string;
  /** Plural for headings, e.g. "Polluting Domains". Defaults to label + "s". */
  pluralLabel?: string;
  description: string;
  severity: Severity;
}

export interface FindingColumn {
  /** Key in Finding.data. */
  key: string;
  label: string;
}

export interface ReadinessCheck {
  name: string;
  ok: boolean;
  message: string;
}

export interface EngineContext<TConfig> {
  config: TConfig;
  monitor: { id: string; clientName: string; label: string | null };
  logger: Logger;
  /** Aborted when the run times out. Pass it to every network call. */
  signal: AbortSignal;
  traceId: string;
}

export interface RawFinding {
  /** Stable across runs for the same underlying issue (used for New vs Recurring). */
  fingerprint: string;
  type: string;
  title: string;
  url?: string;
  data: Record<string, unknown>;
  /** Overrides the finding type's default severity for this finding. */
  severity?: Severity;
  /**
   * Groups findings for triage decisions, e.g. a site's domain ("gartner.com"):
   * "Approve site" applies to every finding with the same groupKey.
   */
  groupKey?: string;
}

export interface EngineResult {
  findings: RawFinding[];
  /** Billable upstream calls actually made. */
  apiCalls: number;
  /** Units inspected, e.g. organic results checked. */
  itemsChecked: number;
  /** Engine-specific stats, shown in the UI and email. */
  stats: Record<string, unknown>;
  /** Non-fatal problems. Any warning marks the run "partial". */
  warnings: string[];
}

export type RunStatus = "running" | "success" | "partial" | "failed";
export type RunTrigger = "cron" | "manual";

export interface ReportFinding extends RawFinding {
  severity: Severity;
  isNew: boolean;
}

/** Everything an email template needs, engine-agnostic. */
export interface RunReport {
  engine: EngineMeta;
  findingTypes: Record<string, FindingTypeMeta>;
  findingColumns: FindingColumn[];
  monitor: { id: string; clientName: string; label: string | null; timezone: string };
  run: {
    id: string;
    status: Exclude<RunStatus, "running">;
    trigger: RunTrigger;
    startedAt: Date;
    finishedAt: Date;
    traceId: string;
  };
  findings: ReportFinding[];
  /** Findings hidden by the monitor's Approve / Ignore decisions. */
  suppressedCount: number;
  apiCalls: number;
  itemsChecked: number;
  stats: Record<string, unknown>;
  statLines: StatLine[];
  warnings: string[];
  errorMessage?: string;
  dashboardUrl: string;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}
