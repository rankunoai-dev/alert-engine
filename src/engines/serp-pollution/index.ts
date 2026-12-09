import { getSettings } from "@/core/config/env";
import { ConfigurationError, IntegrationError } from "@/core/errors";
import type { AlertEngine, EngineResult, RawFinding, StatLine } from "@/engines/types";
import { triageWithClaude, type AiItem, type AiVerdict } from "./ai-triage";
import { configFields, configSections, defaultConfig, serpPollutionConfigSchema, type SerpPollutionConfig } from "./config";
import { renderSerpPollutionEmail } from "./email-template";
import { parseResultUrl } from "./hostname";
import { createMatcher, type FindingKind } from "./matcher";
import { MAX_PLANNED_QUERIES, QUERY_KIND_LABEL, buildSearchPlan, overflowExclusions, type QueryKind } from "./queries";
import { createRedirectResolver, isGoogleRedirect } from "./redirects";
import {
  CATEGORY_LABEL,
  assessExternal,
  brandTokens,
  registrableDomain,
  scoreToSeverity,
  subdomainRisk,
  type ExternalAssessment,
} from "./risk";
import { CallBudget, SerperClient, scanQuery, type QueryScan } from "./serper";

/**
 * Engine #1: SERP Brand Pollution & Subdomain Leak detection.
 *
 * 1. Builds the run's searches (queries.ts): leaked-subdomain searches, the
 *    client's own brand searches, and junk & scam searches.
 * 2. Scans Google organic results via Serper.dev and drops allowed hosts.
 * 3. Scores what is left:
 *    - unapproved_subdomain: severity from the subdomain's name (risk.ts)
 *    - external_spam ("Polluting Domain"): free rule checks, then optionally
 *      Claude's review (ai-triage.ts). Low-risk results become "info"
 *      findings, which are listed but never trigger an ALERT.
 */

interface QueryStats {
  query: string;
  kind: QueryKind;
  pagesScanned: number;
  resultsChecked: number;
  error?: string;
}

interface Candidate {
  fingerprint: string;
  kind: FindingKind;
  hostname: string;
  url: string;
  title: string;
  snippet: string;
  queries: string[];
  queryKind: QueryKind;
  page: number;
  position: number;
  ownedRoot?: string;
}

/**
 * Groups query errors by cause: "Serper rejected the API key (...). Affected
 * queries: "a", "b"." The page prefix ("page 1: ") is dropped for grouping.
 */
function describeFailures(queryStats: QueryStats[]): string {
  const byCause = new Map<string, string[]>();
  for (const q of queryStats) {
    if (!q.error) continue;
    const cause = q.error.replace(/^page \d+: /, "");
    byCause.set(cause, [...(byCause.get(cause) ?? []), q.query]);
  }
  return [...byCause]
    .map(([cause, queries]) => `${cause.replace(/\.$/, "")}. Affected ${queries.length === 1 ? "query" : "queries"}: ${queries.map((q) => `"${q}"`).join(", ")}.`)
    .join(" ");
}

/** Rule assessment, overridden by the AI verdict where it has one. */
export function combineAssessment(rule: ExternalAssessment, ai?: AiVerdict): ExternalAssessment {
  if (!ai) return rule;
  const aiReason = `AI: ${ai.reason}`;
  // Strong rule hits (adult, gambling, look-alike domains) stand even if the AI disagrees.
  if ((ai.category === "legitimate" || ai.category === "unrelated") && rule.score < 70) {
    return { score: Math.min(ai.risk, 15), category: ai.category, reasons: [aiReason, ...rule.reasons] };
  }
  if (ai.risk >= rule.score) return { score: ai.risk, category: ai.category, reasons: [aiReason, ...rule.reasons] };
  return { score: rule.score, category: rule.category, reasons: [...rule.reasons, aiReason] };
}

function foundFor(queries: string[]): string {
  return queries.map((q) => `"${q}"`).join(", ");
}

export const serpPollutionEngine: AlertEngine<SerpPollutionConfig> = {
  meta: {
    slug: "serp-pollution",
    name: "SERP Brand Pollution",
    description:
      "Watches Google for the client's leaked subdomains (staging, UAT, login servers) and for junk, scam and phishing sites using the brand, and alerts only on real threats.",
    version: "2.0.0",
    findingNoun: { singular: "Polluting / Unapproved URL", plural: "Polluting / Unapproved URLs" },
  },
  configSchema: serpPollutionConfigSchema,
  defaultConfig,
  configFields,
  configSections,
  findingTypes: {
    unapproved_subdomain: {
      label: "Unapproved Subdomain",
      pluralLabel: "Unapproved Subdomains",
      description: "A subdomain of the client's own domain that is not on the allowed list: often a test, staging or login server that should not be in Google.",
      severity: "warning",
    },
    external_spam: {
      // The stored key stays external_spam; only the label changed.
      label: "Polluting Domain",
      pluralLabel: "Polluting Domains",
      description: "An external site using the brand: scored for phishing, scams, adult / gambling content, impersonation and other junk.",
      severity: "info",
    },
  },
  findingColumns: [
    { key: "whyFlagged", label: "Why flagged" },
    { key: "foundFor", label: "Found for" },
    { key: "rank", label: "Rank" },
  ],

  checkReadiness() {
    const s = getSettings();
    const serper = Boolean(s.SERPER_API_KEY);
    return [
      { name: "Serper.dev API key", ok: serper, message: serper ? "SERPER_API_KEY is set" : "Set SERPER_API_KEY in .env" },
      {
        name: "Claude API key (optional AI review)",
        ok: true,
        message: s.ANTHROPIC_API_KEY ? `Set; AI review uses ${s.AI_TRIAGE_MODEL}` : "Not set: monitors with AI review use rule checks only",
      },
    ];
  },

  estimateApiCalls(config) {
    return buildSearchPlan(config).reduce((sum, q) => sum + q.pages, 0);
  },

  validateConfig(config) {
    const errors: Record<string, string> = {};
    const all = buildSearchPlan(config, Infinity);
    if (all.length === 0) {
      errors.queries = "Nothing to search: add a brand search, add a brand name for the junk & scam searches, or turn on leaked-subdomain search.";
    } else if (all.length > MAX_PLANNED_QUERIES) {
      errors.junkQueryTemplates = `These settings make ${all.length} searches per run; the limit is ${MAX_PLANNED_QUERIES}. Use fewer brand names, junk searches or sister domains.`;
    }
    if (config.scanForJunk && config.brandTerms.length === 0) {
      errors.brandTerms = "Add at least one brand name, or turn off \"Search for junk & scam sites\".";
    }
    return errors;
  },

  plannedWork(config) {
    const plan = buildSearchPlan(config);
    const kinds = [...new Set(plan.map((q) => q.kind))];
    return kinds.map((kind) => {
      const qs = plan.filter((q) => q.kind === kind);
      const pages = qs.reduce((s, q) => s + q.pages, 0);
      return { label: `${QUERY_KIND_LABEL[kind]}: ${qs.length} search${qs.length === 1 ? "" : "es"}, up to ${pages} credits`, items: qs.map((q) => q.query) };
    });
  },

  async execute({ config, logger, signal }): Promise<EngineResult> {
    const settings = getSettings();
    if (!settings.SERPER_API_KEY) throw new ConfigurationError("SERPER_API_KEY is not set");

    const plan = buildSearchPlan(config);
    if (!plan.length) throw new ConfigurationError("This monitor has no searches configured");

    const client = new SerperClient({ apiKey: settings.SERPER_API_KEY });
    const budget = new CallBudget(settings.SERPER_MAX_CALLS_PER_RUN);
    const matches = createMatcher(config);
    const redirects = createRedirectResolver({ signal });
    let redirectsResolved = 0;
    let redirectsUnresolved = 0;

    const warnings: string[] = [];
    const queryStats: QueryStats[] = [];
    const candidates = new Map<string, Candidate>();
    let itemsChecked = 0;

    const planned = plan.reduce((s, q) => s + q.pages, 0);
    if (planned > budget.limit) {
      warnings.push(`Planned ${planned} Serper calls exceeds the per-run limit of ${budget.limit}; later searches will be skipped.`);
    }

    for (const pq of plan) {
      if (signal.aborted) {
        warnings.push(`Run timed out before search "${pq.query}" was run.`);
        queryStats.push({ query: pq.query, kind: pq.kind, pagesScanned: 0, resultsChecked: 0, error: "not run (timeout)" });
        continue;
      }

      const scan: QueryScan = await scanQuery(client, { query: pq.query, gl: config.gl, hl: config.hl, maxPages: pq.pages }, { signal, budget, logger });
      if (scan.error) warnings.push(`Search "${pq.query}" stopped early at ${scan.error}`);

      let resultsChecked = 0;
      for (const page of scan.pages) {
        // Google redirect links hide the real URL: recover them (in parallel) first.
        const links = await Promise.all(
          page.results.map(async (r) => {
            if (!isGoogleRedirect(r.link)) return r.link;
            const real = await redirects.resolve(r.link);
            if (real) redirectsResolved += 1;
            else redirectsUnresolved += 1;
            return real;
          }),
        );
        for (const [i, result] of page.results.entries()) {
          resultsChecked += 1;
          const link = links[i];
          if (!link) continue;
          const parsed = parseResultUrl(link);
          if (!parsed) continue;
          const verdict = matches(parsed.hostname);
          if (verdict.allowed) continue;

          const fingerprint = `${verdict.kind}:${parsed.normalizedUrl}`;
          const existing = candidates.get(fingerprint);
          if (existing) {
            // Same URL seen again (another search or page): keep the first, note the search.
            if (!existing.queries.includes(pq.query)) existing.queries.push(pq.query);
            continue;
          }
          candidates.set(fingerprint, {
            fingerprint,
            kind: verdict.kind,
            hostname: parsed.hostname,
            url: parsed.normalizedUrl,
            title: result.title || parsed.hostname,
            snippet: result.snippet ?? "",
            queries: [pq.query],
            queryKind: pq.kind,
            page: result.page,
            position: result.position,
            ownedRoot: verdict.ownedRoot,
          });
        }
      }
      itemsChecked += resultsChecked;
      queryStats.push({ query: pq.query, kind: pq.kind, pagesScanned: scan.pages.length, resultsChecked, error: scan.error });
      logger.info("query scanned", { query: pq.query, kind: pq.kind, pages: scan.pages.length, resultsChecked });
    }

    const pagesScanned = queryStats.reduce((sum, q) => sum + q.pagesScanned, 0);
    if (pagesScanned === 0) {
      // Nothing came back at all: report a failed run, never a false all-clear.
      throw new IntegrationError(`No Serper results could be fetched. ${describeFailures(queryStats)}`.trim());
    }
    if (redirectsUnresolved > 0) {
      warnings.push(`${redirectsUnresolved} result(s) came back as Google redirect links whose real address could not be recovered; they were skipped.`);
    }

    // ── Score external results: rules, then the optional AI review ──
    const externals = [...candidates.values()].filter((c) => c.kind === "external_spam");
    const ruleCtx = {
      brandTokens: brandTokens(config.brandTerms),
      ownedLabels: [config.primaryDomain, ...config.sisterDomains].map((d) => registrableDomain(d).split(".")[0]),
    };
    const ruleScores = new Map(externals.map((c) => [c.fingerprint, assessExternal(c, ruleCtx)]));

    let aiVerdicts = new Map<string, AiVerdict>();
    let aiNote = "Off";
    if (config.aiTriage && externals.length) {
      if (!settings.ANTHROPIC_API_KEY) {
        aiNote = "On, but ANTHROPIC_API_KEY is not set: rule checks only";
      } else {
        // Review the riskiest-looking results first if there are more than the cap.
        const ordered = [...externals].sort((a, b) => ruleScores.get(b.fingerprint)!.score - ruleScores.get(a.fingerprint)!.score);
        const reviewed = ordered.slice(0, settings.AI_TRIAGE_MAX_RESULTS);
        const items: AiItem[] = reviewed.map((c, id) => ({
          id,
          url: c.url,
          domain: c.hostname,
          title: c.title,
          snippet: c.snippet,
          query: c.queries[0],
          ruleFlags: ruleScores.get(c.fingerprint)!.reasons,
        }));
        const ai = await triageWithClaude(items, {
          apiKey: settings.ANTHROPIC_API_KEY,
          model: settings.AI_TRIAGE_MODEL,
          brand: { names: config.brandTerms, description: config.brandDescription, ownedDomains: [config.primaryDomain, ...config.sisterDomains] },
          signal,
          logger,
        });
        aiVerdicts = new Map([...ai.verdicts].map(([id, v]) => [reviewed[id].fingerprint, v]));
        aiNote = ai.note + (externals.length > reviewed.length ? `; ${externals.length - reviewed.length} lower-risk results not reviewed (AI_TRIAGE_MAX_RESULTS)` : "");
      }
    }

    // ── Findings ──
    const findings: RawFinding[] = [];
    for (const c of candidates.values()) {
      const common = {
        hostname: c.hostname,
        query: c.queries[0],
        queries: c.queries,
        queryKind: c.queryKind,
        foundFor: foundFor(c.queries),
        page: c.page,
        position: c.position,
        rank: `Page ${c.page} · #${c.position}`,
        snippet: c.snippet,
      };
      if (c.kind === "unapproved_subdomain") {
        const risk = subdomainRisk(c.hostname, c.ownedRoot ?? config.primaryDomain, config.riskySubdomainWords);
        findings.push({
          fingerprint: c.fingerprint,
          type: c.kind,
          title: c.title,
          url: c.url,
          severity: risk.severity,
          groupKey: c.hostname,
          data: { ...common, ownedRoot: c.ownedRoot, category: "leaked_subdomain", reasons: [risk.reason], whyFlagged: risk.reason },
        });
        continue;
      }
      const ai = aiVerdicts.get(c.fingerprint);
      const final = combineAssessment(ruleScores.get(c.fingerprint)!, ai);
      const categoryLabel = CATEGORY_LABEL[final.category];
      findings.push({
        fingerprint: c.fingerprint,
        type: c.kind,
        title: c.title,
        url: c.url,
        severity: scoreToSeverity(final.score),
        groupKey: registrableDomain(c.hostname),
        data: {
          ...common,
          category: final.category,
          categoryLabel,
          riskScore: final.score,
          reasons: final.reasons,
          whyFlagged: final.reasons.length ? `${categoryLabel}: ${final.reasons.slice(0, 2).join("; ")}` : categoryLabel,
          ...(ai ? { ai } : {}),
        },
      });
    }

    const overflow = overflowExclusions(config);
    return {
      findings,
      apiCalls: budget.used,
      itemsChecked,
      stats: {
        pagesScanned,
        gl: config.gl,
        hl: config.hl,
        queries: queryStats,
        redirectsResolved,
        redirectsUnresolved,
        aiNote,
        aiReviewed: aiVerdicts.size,
        ...(overflow ? { exclusionOverflow: overflow } : {}),
      },
      warnings,
    };
  },

  summarizeStats(stats): StatLine[] {
    // A failed run has no stats: show nothing rather than "—" and "? / ?".
    if (!Array.isArray(stats.queries)) return [];
    const queries = stats.queries as QueryStats[];
    const count = (k: QueryKind) => queries.filter((q) => (q.kind ?? "custom") === k).length;
    const sub = count("subdomain_new") + count("subdomain_risky");
    const lines: StatLine[] = [
      { label: "Searches run", value: `${queries.length} (${sub} leaked-subdomain, ${count("custom")} brand, ${count("junk")} junk & scam)` },
      { label: "Country / language", value: `${String(stats.gl ?? "?")} / ${String(stats.hl ?? "?")}` },
      { label: "SERP pages scanned", value: String(stats.pagesScanned ?? 0) },
      { label: "Organic URLs inspected", value: String(queries.reduce((s, q) => s + (q.resultsChecked ?? 0), 0)) },
    ];
    if (Number(stats.redirectsResolved) > 0) lines.push({ label: "Google redirect links resolved", value: String(stats.redirectsResolved) });
    if (stats.aiNote) lines.push({ label: "AI review", value: String(stats.aiNote) });
    if (Number(stats.exclusionOverflow) > 0) {
      lines.push({ label: "Note", value: `${stats.exclusionOverflow} allowed subdomain(s) did not fit in the new-hosts search; they are still allowed.` });
    }
    return lines;
  },

  renderEmail: renderSerpPollutionEmail,
};
