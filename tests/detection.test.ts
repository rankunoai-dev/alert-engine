import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSettingsCache } from "@/core/config/env";
import { applyDecisions } from "@/core/triage";
import { combineAssessment, serpPollutionEngine } from "@/engines/serp-pollution";
import type { SerpPollutionConfig } from "@/engines/serp-pollution/config";
import { MAX_PLANNED_QUERIES, buildSearchPlan } from "@/engines/serp-pollution/queries";
import { assessExternal, brandTokens, registrableDomain, scoreToSeverity, subdomainRisk } from "@/engines/serp-pollution/risk";
import type { RawFinding } from "@/engines/types";
import { organicPage, serperFetch, silentLogger } from "./helpers";

const gep: SerpPollutionConfig = serpPollutionEngine.configSchema.parse({
  brandTerms: ["GEP"],
  primaryDomain: "gep.com",
  allowedSubdomains: ["events.gep.com", "europe.gep.com"],
  approvedThirdPartyDomains: ["linkedin.com"],
});

describe("search plan", () => {
  it("excludes approved subdomains, adds risky-name searches, then junk searches", () => {
    const plan = buildSearchPlan(gep);
    expect(plan[0]).toEqual({ query: "site:gep.com -site:www.gep.com -site:events.gep.com -site:europe.gep.com", kind: "subdomain_new", pages: 2 });
    const risky = plan.filter((q) => q.kind === "subdomain_risky");
    expect(risky[0].query).toBe("site:gep.com -site:www.gep.com (inurl:dev OR inurl:uat OR inurl:staging OR inurl:stage OR inurl:test OR inurl:qa OR inurl:sandbox OR inurl:preprod)");
    // Every default risky word is searched, 8 per query.
    expect(risky.flatMap((q) => q.query.match(/inurl:(\w+)/g) ?? []).map((w) => w.slice(6))).toEqual(gep.riskySubdomainWords);
    expect(plan.filter((q) => q.kind === "junk").map((q) => q.query)).toEqual([
      "GEP login",
      "GEP customer care number",
      "GEP careers job offer",
      "GEP scam",
      "GEP apk download",
    ]);
    expect(serpPollutionEngine.estimateApiCalls(gep)).toBe(plan.length * 2);
  });

  it("skips subdomain searches when every subdomain is allowed, and caps the plan", () => {
    expect(buildSearchPlan({ ...gep, allowAllSubdomains: true }).some((q) => q.kind.startsWith("subdomain"))).toBe(false);
    const huge = { ...gep, brandTerms: Array.from({ length: 20 }, (_, i) => `Brand${i}`) };
    expect(buildSearchPlan(huge)).toHaveLength(MAX_PLANNED_QUERIES);
    expect(serpPollutionEngine.validateConfig!(huge).junkQueryTemplates).toMatch(/limit is 60/);
  });

  it("validates settings that would search nothing or junk-scan without a brand", () => {
    const nothing = { ...gep, brandTerms: [], scanForJunk: false, autoSubdomainSearch: false, queries: [] };
    expect(serpPollutionEngine.validateConfig!(nothing).queries).toMatch(/Nothing to search/);
    expect(serpPollutionEngine.validateConfig!({ ...gep, brandTerms: [] }).brandTerms).toMatch(/brand name/);
    expect(serpPollutionEngine.validateConfig!(gep)).toEqual({});
  });
});

describe("risk rules", () => {
  it("rates leaked subdomains by name", () => {
    const r = (h: string) => subdomainRisk(h, "gep.com", gep.riskySubdomainWords).severity;
    expect(r("shopstaging-auth.gep.com")).toBe("critical");
    expect(r("randomname-us.gep.com")).toBe("warning");
    expect(r("shop-idp.gep.com")).toBe("critical");
    expect(r("siteuat.gep.com")).toBe("critical");
    expect(r("suppliernetdev.gep.com")).toBe("critical");
    expect(r("www9.gep.com")).toBe("high");
    expect(r("prod.viewerwopi.gep.com")).toBe("high");
    expect(r("partners.gep.com")).toBe("high");
    expect(r("careers.gep.com")).toBe("warning");
  });

  it("scores external sites: junk high, reputable coverage low", () => {
    const ctx = { brandTokens: brandTokens(["GEP"]), ownedLabels: ["gep"] };
    const score = (url: string, title: string, snippet = "") => assessExternal({ hostname: new URL(url).hostname, url, title, snippet }, ctx);

    expect(scoreToSeverity(score("https://hot-casino.top/gep", "GEP slots casino bonus").score)).toBe("critical");
    expect(scoreToSeverity(score("https://gep-login-portal.xyz/", "GEP SMART Login", "Sign in to your account").score)).toBe("critical");
    expect(scoreToSeverity(score("https://help.example.org/", "GEP customer care number", "Call now +1 800 555 0199 toll free").score)).toBe("high");
    const gartner = score("https://www.gartner.com/reviews/gep", "GEP SMART reviews — scam? Read complaints");
    expect(gartner).toMatchObject({ category: "legitimate" });
    expect(scoreToSeverity(gartner.score)).toBe("info");
    expect(registrableDomain("news.bbc.co.uk")).toBe("bbc.co.uk");
  });

  it("lets the AI clear a weak rule hit but not a strong one", () => {
    const weak = { score: 30, category: "negative_reputation" as const, reasons: ["Scam / fraud / complaint wording"] };
    const strong = { score: 80, category: "adult_gambling" as const, reasons: ["Gambling / casino words"] };
    const unrelated = { aboutBrand: "no" as const, category: "unrelated" as const, risk: 2, reason: "Medicare's GEP rule" };
    expect(combineAssessment(weak, unrelated)).toMatchObject({ score: 2, category: "unrelated" });
    expect(combineAssessment(strong, unrelated)).toMatchObject({ score: 80, category: "adult_gambling" });
    const phishing = { aboutBrand: "yes" as const, category: "phishing" as const, risk: 90, reason: "Fake GEP SMART login" };
    expect(combineAssessment(weak, phishing)).toMatchObject({ score: 90, category: "phishing" });
  });
});

describe("triage decisions", () => {
  const f = (fingerprint: string, groupKey: string): RawFinding => ({ fingerprint, type: "external_spam", title: "t", data: {}, severity: "warning", groupKey });

  it("approved / ignored findings are hidden; threats become Critical; per-URL beats per-site", () => {
    const { kept, suppressed } = applyDecisions(
      [f("a", "gartner.com"), f("b", "gartner.com"), f("c", "medicare.gov"), f("d", "scam.xyz"), f("e", "other.io")],
      [
        { scope: "group", key: "gartner.com", decision: "approved" },
        { scope: "finding", key: "b", decision: "threat" },
        { scope: "finding", key: "c", decision: "ignored" },
        { scope: "group", key: "scam.xyz", decision: "threat" },
      ],
    );
    expect(suppressed).toBe(2);
    expect(kept.map((k) => [k.fingerprint, k.severity, k.data.confirmedThreat ?? false])).toEqual([
      ["b", "critical", true],
      ["d", "critical", true],
      ["e", "warning", false],
    ]);
  });
});

describe("full run with automatic searches", () => {
  beforeEach(() => {
    vi.stubEnv("SERPER_API_KEY", "test-key");
    vi.stubEnv("SERPER_MAX_CALLS_PER_RUN", "100");
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    resetSettingsCache();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetSettingsCache();
  });

  it("finds leaked subdomains and junk with severities, and keeps reputable sites as info", async () => {
    const plan = buildSearchPlan(gep);
    vi.stubGlobal(
      "fetch",
      serperFetch({
        [`${plan[0].query}#1`]: organicPage(["https://shopstaging-auth.gep.com/", "https://www9.gep.com/", "https://events.gep.com/x", "https://randomname-us.gep.com/"]),
        "GEP login#1": organicPage(["https://gep-login-portal.xyz/signin", "https://www.gartner.com/reviews/market/gep", "https://in.linkedin.com/company/gep"]),
      }),
    );

    const result = await serpPollutionEngine.execute({
      config: gep,
      monitor: { id: "m1", clientName: "GEP", label: null },
      logger: silentLogger,
      signal: new AbortController().signal,
      traceId: "t",
    });

    const sev = Object.fromEntries(result.findings.map((f) => [f.url, [f.severity, f.groupKey]]));
    expect(sev).toEqual({
      "https://shopstaging-auth.gep.com/": ["critical", "shopstaging-auth.gep.com"],
      "https://www9.gep.com/": ["high", "www9.gep.com"],
      "https://randomname-us.gep.com/": ["warning", "randomname-us.gep.com"],
      "https://gep-login-portal.xyz/signin": ["critical", "gep-login-portal.xyz"],
      "https://www.gartner.com/reviews/market/gep": ["info", "gartner.com"],
    });
    const portal = result.findings.find((f) => f.url?.includes("portal"))!;
    expect(portal.data).toMatchObject({ queryKind: "junk", foundFor: '"GEP login"', rank: "Page 1 · #1" });
    expect(String(portal.data.whyFlagged)).toMatch(/phishing|brand/i);
    expect(result.stats.aiNote).toBe("Off");
  });

  it("notes when AI review is on but no key is set, and still scores by rules", async () => {
    vi.stubGlobal("fetch", serperFetch({ "GEP scam#1": organicPage(["https://ripoff.example/gep-scam"]) }));
    const result = await serpPollutionEngine.execute({
      config: { ...gep, aiTriage: true, autoSubdomainSearch: false },
      monitor: { id: "m1", clientName: "GEP", label: null },
      logger: silentLogger,
      signal: new AbortController().signal,
      traceId: "t",
    });
    expect(result.stats.aiNote).toMatch(/ANTHROPIC_API_KEY is not set/);
    expect(result.warnings).toEqual([]);
    expect(result.findings[0].severity).toBe("warning");
  });
});
