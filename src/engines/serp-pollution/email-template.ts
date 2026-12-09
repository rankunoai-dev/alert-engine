import { isAlerting, type RenderedEmail, type RunReport } from "@/engines/types";
import { renderGenericEmail } from "@/notifications/email/generic-template";

/**
 * SERP pollution email: the generic template with brand-specific subjects
 * and SERP columns: why a result was flagged, the searches it ranked for, and
 * where it ranked. Only alarming findings (Medium and above) count.
 */
export function renderSerpPollutionEmail(report: RunReport): RenderedEmail {
  const client = report.monitor.label ? `${report.monitor.clientName} (${report.monitor.label})` : report.monitor.clientName;
  const alerting = report.findings.filter(isAlerting);
  const n = alerting.length;
  const critical = alerting.filter((f) => f.severity === "critical").length;

  return renderGenericEmail(report, {
    subjects: {
      alert: `[ALERT] ${client} — ${n} Polluting / Unapproved URL${n === 1 ? "" : "s"} Found${critical ? ` (${critical} Critical)` : ""}`,
      all_clear: `[ALL CLEAR] ${client} — 0 Polluting Domains Found`,
      incomplete: `[INCOMPLETE] ${client} — 0 Polluting Domains in a partial scan`,
    },
    intros: {
      all_clear: `No junk sites, scams or leaked subdomains were found in the Google results checked for ${client}.${
        report.findings.length ? ` ${report.findings.length} lower-risk result${report.findings.length === 1 ? " is" : "s are"} listed at the end for reference.` : ""
      }`,
    },
    columns: [
      { label: "Why flagged", width: "28%", value: (f) => String(f.data.whyFlagged ?? "") },
      {
        label: "Found for",
        width: "20%",
        value: (f) => {
          const queries = Array.isArray(f.data.queries) ? (f.data.queries as string[]) : [String(f.data.query ?? "")];
          return queries.filter(Boolean).map((q) => `"${q}"`).join(", ");
        },
      },
      { label: "Rank", width: "92", nowrap: true, value: (f) => (f.data.page ? `Page ${f.data.page} · #${f.data.position}` : "") },
    ],
  });
}
