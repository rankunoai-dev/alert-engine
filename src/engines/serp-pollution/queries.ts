import type { SerpPollutionConfig } from "./config";

/**
 * Turns a monitor's settings into the exact Google searches one run makes.
 * Pure (no I/O), so the monitor page can show the plan and its cost.
 *
 * Order matters: if the per-run Serper cap is reached, later searches are
 * skipped, so leaked-subdomain searches go first, then the client's own
 * searches, then junk & scam searches.
 */
export type QueryKind = "subdomain_new" | "subdomain_risky" | "custom" | "junk";

export interface PlannedQuery {
  query: string;
  kind: QueryKind;
  pages: number;
}

export const QUERY_KIND_LABEL: Record<QueryKind, string> = {
  subdomain_new: "Leaked subdomains: new hosts",
  subdomain_risky: "Leaked subdomains: risky names",
  custom: "Your brand searches",
  junk: "Junk & scam searches",
};

/** Most -site: exclusions per search; Google ignores words beyond ~32. */
export const MAX_EXCLUSIONS = 24;
/** Risky words per search (each adds "inurl:word OR"). */
const RISKY_WORDS_PER_QUERY = 8;
/** Upper bound on searches per run, whatever the settings. */
export const MAX_PLANNED_QUERIES = 60;

/** Allowed subdomains under `root`, as hosts for -site: (wildcards become their parent). */
function allowedUnder(root: string, allowed: string[]): string[] {
  return [
    ...new Set(
      allowed
        .map((p) => (p.startsWith("*.") ? p.slice(2) : p))
        .filter((h) => h.endsWith(`.${root}`) && h !== `www.${root}`),
    ),
  ];
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** `cap` limits the plan; pass Infinity to count everything the settings ask for. */
export function buildSearchPlan(config: SerpPollutionConfig, cap = MAX_PLANNED_QUERIES): PlannedQuery[] {
  const plan: PlannedQuery[] = [];
  const seen = new Set<string>();
  const add = (query: string, kind: QueryKind, pages: number) => {
    const key = query.toLowerCase().replace(/\s+/g, " ").trim();
    if (!key || seen.has(key) || plan.length >= cap) return;
    seen.add(key);
    plan.push({ query: query.replace(/\s+/g, " ").trim(), kind, pages });
  };

  if (config.autoSubdomainSearch && !config.allowAllSubdomains && config.primaryDomain) {
    for (const root of [config.primaryDomain, ...config.sisterDomains]) {
      const base = `site:${root} -site:www.${root}`;
      const exclusions = allowedUnder(root, config.allowedSubdomains).slice(0, MAX_EXCLUSIONS);
      add([base, ...exclusions.map((h) => `-site:${h}`)].join(" "), "subdomain_new", config.extraQueryPages);
      for (const words of chunk(config.riskySubdomainWords, RISKY_WORDS_PER_QUERY)) {
        add(`${base} (${words.map((w) => `inurl:${w}`).join(" OR ")})`, "subdomain_risky", config.extraQueryPages);
      }
    }
  }

  for (const q of config.queries) add(q, "custom", config.maxPages);

  if (config.scanForJunk) {
    for (const brand of config.brandTerms) {
      for (const template of config.junkQueryTemplates) add(template.replaceAll("{brand}", brand), "junk", config.extraQueryPages);
    }
  }

  return plan;
}

/** Allowed subdomains beyond MAX_EXCLUSIONS for a root (they still are allowed, just not excluded from the search). */
export function overflowExclusions(config: SerpPollutionConfig): number {
  let over = 0;
  for (const root of [config.primaryDomain, ...config.sisterDomains]) {
    over += Math.max(0, allowedUnder(root, config.allowedSubdomains).length - MAX_EXCLUSIONS);
  }
  return over;
}
