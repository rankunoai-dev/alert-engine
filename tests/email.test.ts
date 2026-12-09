import { describe, expect, it } from "vitest";
import { serpPollutionEngine } from "@/engines/serp-pollution";
import type { RunReport } from "@/engines/types";
import { emailVariant, renderGenericEmail } from "@/notifications/email/generic-template";

function report(overrides: Partial<RunReport> = {}): RunReport {
  return {
    engine: serpPollutionEngine.meta,
    findingTypes: serpPollutionEngine.findingTypes,
    findingColumns: serpPollutionEngine.findingColumns,
    monitor: { id: "m1", clientName: "GEP", label: null, timezone: "Asia/Kolkata" },
    run: { id: "r1", status: "success", trigger: "cron", startedAt: new Date("2026-12-08T03:30:00Z"), finishedAt: new Date("2026-12-08T03:31:00Z"), traceId: "t" },
    findings: [],
    apiCalls: 8,
    itemsChecked: 80,
    suppressedCount: 0,
    stats: {},
    statLines: [{ label: "SERP pages scanned", value: "8" }],
    warnings: [],
    dashboardUrl: "http://localhost:3000/monitors/m1?run=r1",
    ...overrides,
  };
}

const finding = {
  fingerprint: "external_spam:https://spam.io/",
  type: "external_spam",
  title: "<script>alert(1)</script>",
  url: "https://spam.io/",
  data: { query: "gep", page: 1, position: 3, hostname: "spam.io", rank: "Page 1 · #3" },
  severity: "warning" as const,
  isNew: true,
};

describe("run emails", () => {
  const render = serpPollutionEngine.renderEmail!;

  it("sends an ALL CLEAR email when there are 0 findings", () => {
    const email = render(report());
    expect(emailVariant(report())).toBe("all_clear");
    expect(email.subject).toBe("[ALL CLEAR] GEP — 0 Polluting Domains Found");
    expect(email.text).toContain("SERP pages scanned: 8");
    expect(email.text).toContain("SERP pages scanned: 8");
    // The engine summarises its own counts, so the generic line is not repeated.
    expect(email.text).not.toContain("Items inspected");
  });

  it("sends an ALERT email listing findings with New/Recurring status", () => {
    const email = render(report({ findings: [finding, { ...finding, fingerprint: "x", isNew: false, url: "https://b.io/" }] }));
    expect(email.subject).toBe("[ALERT] GEP — 2 Polluting / Unapproved URLs Found");
    expect(email.html).toContain("New");
    expect(email.html).toContain("Recurring");
    expect(email.text).toContain("POLLUTING DOMAINS (2)");
    expect(email.text).toContain("1. [MEDIUM] [NEW] <script>alert(1)</script>");
  });

  it("only alarming findings trigger an ALERT; low-risk ones are listed as not alarming", () => {
    const low = { ...finding, fingerprint: "low", url: "https://www.gartner.com/gep", title: "Gartner", severity: "info" as const, data: { whyFlagged: "Legitimate mention" } };
    const quiet = render(report({ findings: [low] }));
    expect(quiet.subject).toBe("[ALL CLEAR] GEP — 0 Polluting Domains Found");
    expect(quiet.text).toContain("NOT ALARMING (1)");
    expect(quiet.html).toContain("gartner.com");

    const critical = { ...finding, fingerprint: "c", url: "https://smartstaging-auth.gep.com/", type: "unapproved_subdomain", severity: "critical" as const };
    const loud = render(report({ findings: [low, finding, critical], suppressedCount: 4 }));
    expect(loud.subject).toBe("[ALERT] GEP — 2 Polluting / Unapproved URLs Found (1 Critical)");
    // Critical first, whatever the input order.
    expect(loud.text.indexOf("smartstaging-auth")).toBeLessThan(loud.text.indexOf("https://spam.io/"));
    expect(loud.text).toContain("Hidden by your decisions: 4");
  });

  it("escapes HTML from search results", () => {
    const email = render(report({ findings: [finding] }));
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
  });

  it("never sends ALL CLEAR for a partial run", () => {
    const r = report({ run: { ...report().run, status: "partial" }, warnings: ["Query x failed"] });
    expect(render(r).subject).toMatch(/^\[INCOMPLETE\]/);
  });

  it("sends a RUN FAILED email when the run failed", () => {
    const r = report({ run: { ...report().run, status: "failed" }, errorMessage: "Serper down" });
    const email = render(r);
    expect(email.subject).toMatch(/^\[RUN FAILED\] GEP/);
    expect(email.text).toContain("Serper down");
  });

  it("generic template works for engines without a custom email", () => {
    const email = renderGenericEmail(report({ findings: [finding] }));
    expect(email.subject).toBe("[ALERT] GEP — 1 Polluting / Unapproved URL Found");
    expect(email.html).toContain("Page 1 · #3");
  });
});

describe("email date formatting", () => {
  it("shows the monitor's local time, not a raw ISO string", async () => {
    const { formatDateTime } = await import("@/notifications/email/layout");
    const when = new Date("2026-12-08T11:00:23.265Z");
    expect(formatDateTime(when, "Asia/Kolkata")).toBe("8 Dec 2026, 16:30 GMT+5:30");
    expect(formatDateTime(when, "Not/AZone")).toBe("8 Dec 2026, 11:00 UTC");
  });
});
