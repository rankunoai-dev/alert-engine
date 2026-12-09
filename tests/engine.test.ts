import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetSettingsCache } from "@/core/config/env";
import { serpPollutionEngine } from "@/engines/serp-pollution";
import type { SerpPollutionConfig } from "@/engines/serp-pollution/config";
import { organicPage, serperFetch, silentLogger } from "./helpers";

const config: SerpPollutionConfig = serpPollutionEngine.configSchema.parse({
  queries: ["gep software", "gep smart"],
  maxPages: 2,
  primaryDomain: "gep.com",
  allowedSubdomains: ["blog.gep.com"],
  sisterDomains: ["smartbygep.com"],
  approvedThirdPartyDomains: ["linkedin.com"],
  // These tests cover the custom-search path; the automatic searches have their own tests.
  autoSubdomainSearch: false,
  scanForJunk: false,
});

function run(cfg = config) {
  return serpPollutionEngine.execute({
    config: cfg,
    monitor: { id: "m1", clientName: "GEP", label: null },
    logger: silentLogger,
    signal: new AbortController().signal,
    traceId: "t1",
  });
}

describe("serp-pollution engine", () => {
  beforeEach(() => {
    vi.stubEnv("SERPER_API_KEY", "test-key");
    vi.stubEnv("SERPER_MAX_CALLS_PER_RUN", "60");
    resetSettingsCache();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    resetSettingsCache();
  });

  it("classifies results, dedupes URLs across queries and counts stats", async () => {
    vi.stubGlobal(
      "fetch",
      serperFetch({
        "gep software#1": organicPage([
          "https://www.gep.com/software",
          "https://blog.gep.com/post",
          "https://smartstaging-auth.gep.com/login",
          "https://spam-gep.xyz/review",
        ]),
        "gep software#2": organicPage(["https://in.linkedin.com/company/gep", "https://smartbygep.com/"]),
        "gep smart#1": organicPage(["https://spam-gep.xyz/review", "https://qa.smartbygep.com/"]),
        "gep smart#2": { organic: [] },
      }),
    );

    const result = await run();

    expect(result.warnings).toEqual([]);
    expect(result.apiCalls).toBe(4);
    expect(result.itemsChecked).toBe(8);
    expect(result.stats.pagesScanned).toBe(4);

    const byUrl = Object.fromEntries(result.findings.map((f) => [f.url, f]));
    expect(Object.keys(byUrl).sort()).toEqual([
      "https://qa.smartbygep.com/",
      "https://smartstaging-auth.gep.com/login",
      "https://spam-gep.xyz/review",
    ]);
    expect(byUrl["https://smartstaging-auth.gep.com/login"]).toMatchObject({
      type: "unapproved_subdomain",
      fingerprint: "unapproved_subdomain:https://smartstaging-auth.gep.com/login",
      data: { hostname: "smartstaging-auth.gep.com", page: 1, position: 3, query: "gep software" },
    });
    expect(byUrl["https://spam-gep.xyz/review"]).toMatchObject({ type: "external_spam", data: { queries: ["gep software", "gep smart"] } });
  });

  it("returns warnings (partial run) when one query fails but others succeed", async () => {
    vi.stubGlobal(
      "fetch",
      serperFetch({ "gep software#1": organicPage(["https://spam.io/"]), "gep software#2": { organic: [] }, "gep smart#1": { status: 400 } }),
    );
    const result = await run();
    expect(result.findings).toHaveLength(1);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/gep smart/);
  });

  it("throws (failed run, never a false all-clear) when nothing could be fetched", async () => {
    vi.stubGlobal("fetch", serperFetch({ "gep software#1": { status: 400 }, "gep smart#1": { status: 400 } }));
    await expect(run()).rejects.toThrow(/No Serper results could be fetched/);
  });

  it("names a shared failure cause once, listing the affected queries", async () => {
    vi.stubGlobal("fetch", serperFetch({ "gep software#1": { status: 403 }, "gep smart#1": { status: 403 } }));
    const err = await run().catch((e) => e);
    expect(err.message).toBe(
      'No Serper results could be fetched. Serper rejected the API key (check SERPER_API_KEY and remaining credits). Affected queries: "gep software", "gep smart".',
    );
  });

  it("shows no stat lines for a failed run with no stats", () => {
    expect(serpPollutionEngine.summarizeStats!({})).toEqual([]);
  });

  it("reports Google redirect links under their real host, and skips ones it cannot recover", async () => {
    const serper = serperFetch({
      "gep software#1": organicPage([
        "https://www.google.com/goto?url=DEV&gsessionid=x",
        "https://www.google.com/goto?url=BROKEN&gsessionid=x",
      ]),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        const href = String(url);
        if (href.includes("url=DEV")) return new Response(null, { status: 302, headers: { Location: "https://businessnetworkdev.gep.com/register" } });
        if (href.includes("url=BROKEN")) return new Response("", { status: 200 });
        return serper(url, init);
      }),
    );

    const result = await run({ ...config, queries: ["gep software"], maxPages: 1 });

    expect(result.findings.map((f) => [f.type, f.url])).toEqual([["unapproved_subdomain", "https://businessnetworkdev.gep.com/register"]]);
    expect(result.findings.some((f) => f.url?.includes("google.com"))).toBe(false);
    expect(result.stats).toMatchObject({ redirectsResolved: 1, redirectsUnresolved: 1 });
    expect(result.warnings[0]).toMatch(/1 result\(s\) came back as Google redirect links/);
  });

  it("refuses to run without an API key", async () => {
    vi.stubEnv("SERPER_API_KEY", "");
    resetSettingsCache();
    await expect(run()).rejects.toThrow(/SERPER_API_KEY/);
    expect(serpPollutionEngine.checkReadiness()[0].ok).toBe(false);
  });

  it("estimates worst-case API calls as the sum of every search's pages", () => {
    expect(serpPollutionEngine.estimateApiCalls(config)).toBe(4);
  });
});
