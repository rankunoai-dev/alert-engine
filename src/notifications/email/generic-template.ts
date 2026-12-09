import { SEVERITY_LABEL, isAlerting, severityRank, type RenderedEmail, type ReportFinding, type RunReport, type Severity } from "@/engines/types";
import {
  COLORS,
  badge,
  button,
  dataTable,
  displayUrl,
  escapeHtml,
  formatDateTime,
  keyValues,
  link,
  notice,
  renderLayout,
  sectionHeading,
  statTiles,
  type TableColumn,
} from "./layout";

/**
 * Engine-agnostic run email. Every run produces one of four variants, so a
 * client never mistakes silence for "all clear":
 *   failed      the run crashed                        [RUN FAILED]
 *   alert       one or more alarming findings          [ALERT]
 *   incomplete  nothing alarming, but some work failed [INCOMPLETE]
 *   all_clear   nothing alarming, full scan            [ALL CLEAR]
 *
 * "Alarming" means severity critical, high or warning (shown as Medium).
 * Info ("Low") findings never trigger an ALERT; they are listed compactly at
 * the end for reference. Findings the client approved or ignored never reach
 * the report at all (suppressedCount says how many).
 */
export type EmailVariant = "failed" | "alert" | "incomplete" | "all_clear";

export function emailVariant(report: RunReport): EmailVariant {
  if (report.run.status === "failed") return "failed";
  if (report.findings.some(isAlerting)) return "alert";
  if (report.run.status === "partial") return "incomplete";
  return "all_clear";
}

export interface EmailColumn {
  label: string;
  value: (f: ReportFinding) => string;
  width?: string;
  nowrap?: boolean;
}

export interface GenericEmailOptions {
  /** Override subject lines per variant. */
  subjects?: Partial<Record<EmailVariant, string>>;
  /** Override the intro sentence per variant (plain text). */
  intros?: Partial<Record<EmailVariant, string>>;
  /** Columns after #, Result, Severity and Status. Defaults to the engine's findingColumns. */
  columns?: EmailColumn[];
}

const ACCENT: Record<EmailVariant, { color: string; soft: string; label: string }> = {
  failed: { color: COLORS.failed, soft: COLORS.failedSoft, label: "Run failed" },
  alert: { color: COLORS.alert, soft: COLORS.alertSoft, label: "Alert" },
  incomplete: { color: COLORS.warning, soft: COLORS.warningSoft, label: "Incomplete" },
  all_clear: { color: COLORS.ok, soft: COLORS.okSoft, label: "All clear" },
};

const SEVERITY: Record<Severity, { color: string; soft: string }> = {
  critical: { color: COLORS.alert, soft: COLORS.alertSoft },
  high: { color: COLORS.high, soft: COLORS.highSoft },
  warning: { color: COLORS.warning, soft: COLORS.warningSoft },
  info: { color: COLORS.info, soft: COLORS.failedSoft },
};

const severityStyle = (s: string) => SEVERITY[s as Severity] ?? SEVERITY.warning;
const severityLabel = (s: string) => SEVERITY_LABEL[s as Severity] ?? s;

/** Most "not alarming" rows listed in the email (the dashboard has them all). */
const MAX_INFO_ROWS = 30;

function monitorName(report: RunReport): string {
  return report.monitor.label ? `${report.monitor.clientName} (${report.monitor.label})` : report.monitor.clientName;
}

function defaultSubject(variant: EmailVariant, report: RunReport): string {
  const client = monitorName(report);
  const n = report.findings.filter(isAlerting).length;
  const noun = report.engine.findingNoun;
  switch (variant) {
    case "failed":
      return `[RUN FAILED] ${client} — ${report.engine.name} did not complete`;
    case "alert":
      return `[ALERT] ${client} — ${n} ${n === 1 ? noun.singular : noun.plural} Found`;
    case "incomplete":
      return `[INCOMPLETE] ${client} — 0 ${noun.plural} in a partial scan`;
    case "all_clear":
      return `[ALL CLEAR] ${client} — 0 ${noun.plural} Found`;
  }
}

function defaultIntro(variant: EmailVariant, report: RunReport): string {
  const alerting = report.findings.filter(isAlerting);
  const n = alerting.length;
  const newCount = alerting.filter((f) => f.isNew).length;
  const low = report.findings.length - n;
  const lowNote = low ? ` ${low} lower-risk result${low === 1 ? " is" : "s are"} listed at the end for reference.` : "";
  switch (variant) {
    case "failed":
      return `The ${report.engine.name} run did not complete, so no results are available. The error is shown below. The next scheduled run will try again.`;
    case "alert":
      return `${n} alarming item${n === 1 ? "" : "s"} found: ${newCount} new since the last run, ${n - newCount} recurring.${lowNote}`;
    case "incomplete":
      return `Nothing alarming was found in the results that were checked, but part of the scan failed. See the warnings below; this is not a full all-clear.${lowNote}`;
    case "all_clear":
      return `Nothing alarming was found. The full scan completed successfully.${lowNote}`;
  }
}

interface Group {
  type: string;
  label: string;
  plural: string;
  description: string;
  color: string;
  findings: ReportFinding[];
}

const bySeverityThenNew = (a: ReportFinding, b: ReportFinding) =>
  severityRank(a.severity) - severityRank(b.severity) || Number(b.isNew) - Number(a.isNew);

/** Findings grouped by type: the group with the most severe finding first; within a group, most severe and New first. */
export function groupFindings(report: RunReport, findings: ReportFinding[] = report.findings): Group[] {
  const order = Object.keys(report.findingTypes);
  const groups = new Map<string, Group>();
  for (const f of findings) {
    let g = groups.get(f.type);
    if (!g) {
      const meta = report.findingTypes[f.type];
      g = {
        type: f.type,
        label: meta?.label ?? f.type,
        plural: meta?.pluralLabel ?? `${meta?.label ?? f.type}s`,
        description: meta?.description ?? "",
        color: COLORS.warning,
        findings: [],
      };
      groups.set(f.type, g);
    }
    g.findings.push(f);
  }
  return [...groups.values()]
    .map((g) => {
      const sorted = [...g.findings].sort(bySeverityThenNew);
      return { ...g, findings: sorted, color: severityStyle(sorted[0].severity).color };
    })
    .sort(
      (a, b) =>
        severityRank(a.findings[0].severity) - severityRank(b.findings[0].severity) || order.indexOf(a.type) - order.indexOf(b.type),
    );
}

function resultCell(f: ReportFinding): string {
  if (!f.url) return `<b>${escapeHtml(f.title)}</b>`;
  const href = escapeHtml(f.url);
  return `<a href="${href}" target="_blank" style="color:${COLORS.link};font-weight:600;text-decoration:none">${escapeHtml(f.title || displayUrl(f.url))}</a><br><font color="${COLORS.muted}" style="font-size:12px;word-break:break-all">${escapeHtml(displayUrl(f.url))}</font>`;
}

const NEW_BADGE = badge("New", COLORS.alert, COLORS.alertSoft);
const RECURRING_BADGE = badge("Recurring", COLORS.muted, COLORS.failedSoft);
const statusBadge = (f: ReportFinding) => (f.isNew ? NEW_BADGE : RECURRING_BADGE);
const severityBadge = (f: ReportFinding) => {
  const s = severityStyle(f.severity);
  return badge(severityLabel(f.severity), s.color, s.soft);
};

export function renderGenericEmail(report: RunReport, opts: GenericEmailOptions = {}): RenderedEmail {
  const variant = emailVariant(report);
  const accent = ACCENT[variant];
  const subject = opts.subjects?.[variant] ?? defaultSubject(variant, report);
  const title = subject.replace(/^\[[^\]]+\]\s*/, "");
  const intro = opts.intros?.[variant] ?? defaultIntro(variant, report);
  const tz = report.monitor.timezone;
  const started = formatDateTime(report.run.startedAt, tz);
  const trigger = report.run.trigger === "cron" ? "Scheduled run" : "Manual run";

  const columns: EmailColumn[] =
    opts.columns ?? report.findingColumns.map((c) => ({ label: c.label, value: (f: ReportFinding) => String(f.data[c.key] ?? "") }));
  const alerting = report.findings.filter(isAlerting);
  const lowRisk = report.findings.filter((f) => !isAlerting(f)).sort((a, b) => Number(b.isNew) - Number(a.isNew));
  const groups = groupFindings(report, alerting);
  const newCount = alerting.filter((f) => f.isNew).length;
  const countOf = (s: Severity) => alerting.filter((f) => f.severity === s).length;
  const suppressed = report.suppressedCount ?? 0;

  const summary = [
    { label: "Client", value: monitorName(report) },
    { label: "Run started", value: started },
    { label: "Trigger", value: trigger },
    ...report.statLines,
    ...(report.statLines.length ? [] : [{ label: "Items inspected", value: String(report.itemsChecked) }]),
    ...(suppressed ? [{ label: "Hidden by your decisions", value: `${suppressed} (approved or ignored in the dashboard)` }] : []),
    { label: "API calls", value: String(report.apiCalls) },
  ];

  // ── HTML ──
  const body: string[] = [`<p style="margin:0 0 18px;font-size:15px;line-height:23px">${escapeHtml(intro)}</p>`];

  if (variant === "alert") {
    body.push(
      statTiles([
        { label: "Alarming", value: alerting.length, color: COLORS.alert },
        { label: "New", value: newCount, color: newCount ? COLORS.alert : COLORS.text },
        { label: "Critical", value: countOf("critical"), color: countOf("critical") ? COLORS.alert : COLORS.text },
        { label: "High", value: countOf("high"), color: countOf("high") ? COLORS.high : COLORS.text },
        { label: "Medium", value: countOf("warning"), color: countOf("warning") ? COLORS.warning : COLORS.text },
        { label: "Not alarming", value: lowRisk.length },
      ]),
    );
  }

  body.push(`<div style="margin:20px 0 4px">${button(report.dashboardUrl, "Open the full report", accent.color)}</div>`);

  if (variant === "failed" && report.errorMessage) {
    body.push(notice("Error", escapeHtml(report.errorMessage), COLORS.alert, COLORS.alertSoft));
  }
  if (report.warnings.length) {
    body.push(
      notice(
        "Warnings",
        `<ul style="margin:0;padding-left:18px">${report.warnings.map((w) => `<li style="margin:2px 0">${escapeHtml(w)}</li>`).join("")}</ul>`,
        COLORS.warning,
        COLORS.warningSoft,
      ),
    );
  }

  const tableColumns: TableColumn[] = [
    { header: "#", width: "28", align: "right" },
    { header: "Result" },
    { header: "Severity", width: "76", nowrap: true },
    { header: "Status", width: "84", nowrap: true },
    ...columns.map((c) => ({ header: c.label, width: c.width, nowrap: c.nowrap })),
  ];
  let index = 0;
  for (const g of groups) {
    body.push(sectionHeading(g.plural, { color: g.color, count: g.findings.length, description: g.description }));
    body.push(
      dataTable(
        tableColumns,
        g.findings.map((f) => [
          `<font color="${COLORS.muted}">${++index}</font>`,
          resultCell(f),
          severityBadge(f),
          statusBadge(f),
          ...columns.map((c) => escapeHtml(c.value(f))),
        ]),
      ),
    );
  }

  if (lowRisk.length) {
    const shown = lowRisk.slice(0, MAX_INFO_ROWS);
    const more = lowRisk.length - shown.length;
    body.push(
      sectionHeading("Not alarming", {
        color: COLORS.muted,
        count: lowRisk.length,
        description: "Checked and judged low-risk (legitimate coverage, unrelated uses of the name). Listed for reference only; they did not trigger this alert.",
      }),
    );
    body.push(
      dataTable(
        [{ header: "Result" }, { header: "Why it's low-risk", width: "40%" }],
        shown.map((f) => [
          f.url ? link(f.url, displayUrl(f.url)) : escapeHtml(f.title),
          `<font color="${COLORS.muted}">${escapeHtml(String(f.data.whyFlagged ?? ""))}</font>`,
        ]),
      ),
    );
    if (more > 0) {
      body.push(`<p style="margin:6px 0 0;font-size:12px;color:${COLORS.muted}">…and ${more} more in the ${link(report.dashboardUrl, "dashboard")}.</p>`);
    }
  }

  body.push(sectionHeading("Run summary"));
  body.push(keyValues(summary));

  const html = renderLayout({
    preheader: intro,
    eyebrow: `${report.engine.name} · ${accent.label}`,
    title,
    meta: `${started} · ${trigger}`,
    accent: accent.color,
    body: body.join("\n"),
    footer: `Sent by the RankUno Alert Engine. ${link(report.dashboardUrl, "View this run in the dashboard")} · Run ${escapeHtml(report.run.id)}`,
  });

  // ── Plain text ──
  const rule = (s: string) => `${s}\n${"-".repeat(Math.min(s.length, 60))}`;
  const text: string[] = [subject, "", intro, "", `Open the full report: ${report.dashboardUrl}`];
  if (variant === "failed" && report.errorMessage) text.push("", rule("ERROR"), report.errorMessage);
  if (report.warnings.length) text.push("", rule("WARNINGS"), ...report.warnings.map((w) => `- ${w}`));
  index = 0;
  for (const g of groups) {
    text.push("", rule(`${g.plural.toUpperCase()} (${g.findings.length})`));
    for (const f of g.findings) {
      text.push(`${++index}. [${severityLabel(f.severity).toUpperCase()}] [${f.isNew ? "NEW" : "RECURRING"}] ${f.title}`);
      if (f.url) text.push(`   ${f.url}`);
      const extra = columns
        .map((c) => [c.label, c.value(f)] as const)
        .filter(([, v]) => v)
        .map(([l, v]) => `${l}: ${v}`)
        .join(" · ");
      if (extra) text.push(`   ${extra}`);
    }
  }
  if (lowRisk.length) {
    text.push("", rule(`NOT ALARMING (${lowRisk.length})`));
    for (const f of lowRisk.slice(0, MAX_INFO_ROWS)) text.push(`- ${f.url ?? f.title}`);
    if (lowRisk.length > MAX_INFO_ROWS) text.push(`- …and ${lowRisk.length - MAX_INFO_ROWS} more in the dashboard`);
  }
  text.push("", rule("RUN SUMMARY"), ...summary.map((s) => `${s.label}: ${s.value}`));

  return { subject, html, text: text.join("\n") };
}
