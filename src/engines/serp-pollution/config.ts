import { z } from "zod";
import type { ConfigField } from "@/engines/types";
import { normalizeHostInput } from "./hostname";

/** Hard ceilings that keep one run's Serper spend bounded. */
export const MAX_QUERIES = 25;
export const MAX_PAGES = 10;
export const MAX_AUTO_PAGES = 5;

/** Words that mark a subdomain as risky; also used to build the risky-name searches. */
export const DEFAULT_RISKY_WORDS = [
  "dev",
  "uat",
  "staging",
  "stage",
  "test",
  "qa",
  "sandbox",
  "preprod",
  "auth",
  "idp",
  "sts",
  "sso",
  "login",
  "api",
  "admin",
  "internal",
];

/** Searches where scam, phishing and junk sites tend to show up. {brand} is replaced by each brand name. */
export const DEFAULT_JUNK_TEMPLATES = [
  "{brand} login",
  "{brand} customer care number",
  "{brand} careers job offer",
  "{brand} scam",
  "{brand} apk download",
];

function hostList(opts: { allowWildcard?: boolean; stripWww?: boolean }, what: string) {
  return z
    .array(z.string())
    .default([])
    .transform((list, ctx) => {
      const out = new Set<string>();
      for (const raw of list) {
        if (!raw.trim()) continue;
        const host = normalizeHostInput(raw, opts);
        if (!host) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${raw}" is not a valid ${what}` });
          continue;
        }
        out.add(host);
      }
      return [...out];
    });
}

const textList = (max: number, itemMax = 200) =>
  z
    .array(z.string())
    .default([])
    .transform((list) => [...new Set(list.map((s) => s.trim()).filter(Boolean))])
    .pipe(z.array(z.string().max(itemMax)).max(max, `At most ${max} entries`));

export const serpPollutionConfigSchema = z.object({
  // ── Client brand ──
  brandTerms: textList(5, 80),
  brandDescription: z.string().trim().max(1500).default(""),

  // ── Your searches ──
  queries: textList(MAX_QUERIES, 400),
  maxPages: z.coerce.number().int().min(1).max(MAX_PAGES).default(4),
  gl: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}$/, "Country must be a 2-letter code, e.g. us, in, gb")
    .default("us"),
  hl: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2}(-[a-z]{2})?$/, "Language must look like en or pt-br")
    .default("en"),

  // ── Leaked subdomains ──
  autoSubdomainSearch: z.boolean().default(true),
  riskySubdomainWords: z
    .array(z.string())
    .default(DEFAULT_RISKY_WORDS)
    .transform((list) => [...new Set(list.map((w) => w.trim().toLowerCase()).filter(Boolean))])
    .pipe(z.array(z.string().regex(/^[a-z0-9-]{2,30}$/, "Use plain words like dev or uat (letters, digits, hyphens)")).max(40)),

  // ── Junk & scam detection ──
  scanForJunk: z.boolean().default(true),
  junkQueryTemplates: z
    .array(z.string())
    .default(DEFAULT_JUNK_TEMPLATES)
    .transform((list) => [...new Set(list.map((s) => s.trim()).filter(Boolean))])
    .pipe(z.array(z.string().max(200).refine((t) => t.includes("{brand}"), "Each search must contain {brand}")).max(15)),
  extraQueryPages: z.coerce.number().int().min(1).max(MAX_AUTO_PAGES).default(2),
  aiTriage: z.boolean().default(false),

  // ── What is allowed ──
  primaryDomain: z.string().transform((raw, ctx) => {
    const host = normalizeHostInput(raw, { stripWww: true });
    if (!host) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter the client's main domain, e.g. gep.com" });
      return z.NEVER;
    }
    return host;
  }),
  allowedSubdomains: hostList({ allowWildcard: true }, "subdomain or *.wildcard"),
  allowAllSubdomains: z.boolean().default(false),
  sisterDomains: hostList({ stripWww: true }, "domain"),
  approvedThirdPartyDomains: hostList({ stripWww: true }, "domain"),
});

export type SerpPollutionConfig = z.infer<typeof serpPollutionConfigSchema>;

export const defaultConfig = {
  brandTerms: [],
  brandDescription: "",
  queries: [],
  maxPages: 4,
  gl: "us",
  hl: "en",
  autoSubdomainSearch: true,
  riskySubdomainWords: DEFAULT_RISKY_WORDS,
  scanForJunk: true,
  junkQueryTemplates: DEFAULT_JUNK_TEMPLATES,
  extraQueryPages: 2,
  aiTriage: false,
  primaryDomain: "",
  allowedSubdomains: [],
  allowAllSubdomains: false,
  sisterDomains: [],
  approvedThirdPartyDomains: ["linkedin.com", "wikipedia.org", "g2.com", "youtube.com"],
};

const GEP = "GEP";

export const configSections: Record<string, string> = {
  "Client brand": "Who the client is. The brand names drive the junk & scam searches; the description helps the optional AI review tell real threats from harmless mentions.",
  "What to search": "Which Google searches are checked, in which country and language, and how deep.",
  "Leaked subdomains": "Finds the client's own test, staging and login servers that Google has indexed by mistake (the kind you would remove in Search Console).",
  "Junk & scam detection": "Finds outside sites using the brand for phishing, fake support numbers, job scams, cracked downloads or adult / gambling spam.",
  "What is allowed": "Everything listed here is the client's own or trusted, so it is never reported. Results you approve on the monitor page are added on top of this.",
};

export const configFields: ConfigField[] = [
  // ── Client brand ──
  {
    key: "brandTerms",
    type: "list",
    label: "Brand names",
    section: "Client brand",
    placeholder: "GEP\nGEP SMART",
    help: "One per line. Used to build the junk & scam searches automatically.",
    guide: `The names people type into Google to find this client: the company name and its best-known product names.

Each brand name is combined with every junk & scam search below (e.g. "GEP login", "GEP SMART customer care number"), so every extra name adds searches. 1 to 3 names is usually right.

Leave out generic words that are not brand-specific (e.g. "procurement software").`,
    example: ["GEP", "GEP SMART"],
    exampleLabel: GEP,
  },
  {
    key: "brandDescription",
    type: "textarea",
    label: "What the client does",
    section: "Client brand",
    placeholder: "GEP is a procurement and supply chain software and consulting company…",
    help: "Two or three sentences. The AI review uses it to tell this brand apart from other things with the same name.",
    guide: `Describe the company, its products and its main websites in plain words. Also list other things that share the name, so the AI review can ignore them.

This matters most for short or common brand names. "GEP" also means Medicare's General Enrollment Period, Gene Expression Profiling and the Genomics Education Partnership. Without this description those pages look like brand mentions.

Only used when "AI review" is on.`,
    example:
      "GEP (gep.com) is a procurement and supply chain software and consulting company based in Clark, New Jersey. Products: GEP SMART, GEP NEXXE, GEP Quantum Intelligence and GEP GREEN; suppliers use the GEP Business Network portal. Unrelated uses of the letters GEP include Medicare's General Enrollment Period, Gene Expression Profiling, the Genomics Education Partnership and Kubernetes Gateway Enhancement Proposals.",
    exampleLabel: GEP,
  },

  // ── Your searches ──
  {
    key: "queries",
    type: "list",
    label: "Your brand searches",
    section: "What to search",
    placeholder: "GEP software\nGEP SMART\nGEP procurement",
    help: "Optional, one per line. The subdomain and junk searches below are added automatically.",
    guide: `Searches whose results you want watched, typed exactly as a person would type them into Google.

Prefer specific searches over the bare brand. "GEP" alone mostly returns other things called GEP; "GEP procurement" or "GEP software" returns results about the client.

You no longer need to add site: searches here. "Search for leaked subdomains" builds them for you.`,
    example: ["GEP software", "GEP SMART", "GEP procurement"],
    exampleLabel: GEP,
  },
  {
    key: "maxPages",
    type: "number",
    label: "Pages per brand search",
    section: "What to search",
    min: 1,
    max: MAX_PAGES,
    help: "Google result pages per search above (10 results each). Each page costs one Serper credit.",
    guide: `How deep to look for each of your brand searches. Junk sites often rank on pages 2–4, so 3 or 4 is a good balance.

Cost per run for this part = number of brand searches × pages.`,
    example: 4,
    exampleLabel: GEP,
  },
  {
    key: "gl",
    type: "text",
    label: "Country (gl)",
    section: "What to search",
    placeholder: "us",
    help: "2-letter country code: whose Google results to check.",
    guide: "The Google country edition to check: us, in, gb, de… Results differ by country. To watch several markets, create one monitor per country.",
    example: "us",
    exampleLabel: GEP,
  },
  {
    key: "hl",
    type: "text",
    label: "Language (hl)",
    section: "What to search",
    placeholder: "en",
    guide: "Interface language for the searches, e.g. en, de, fr, pt-br. Use the main language of the market in Country.",
    example: "en",
    exampleLabel: GEP,
  },

  // ── Leaked subdomains ──
  {
    key: "autoSubdomainSearch",
    type: "boolean",
    label: "Search for leaked subdomains",
    section: "Leaked subdomains",
    help: "Adds site: searches that find the client's own subdomains in Google (staging, UAT, login servers…).",
    guide: `For the primary domain and each sister domain this adds:

1. A "new hosts" search: site:gep.com that leaves out www and every allowed subdomain (-site:events.gep.com …), so known sites don't fill the results and every result is a host you haven't approved yet.
2. Risky-name searches: site:gep.com combined with the risky words below (inurl:dev OR inurl:uat …).

Each search uses "Pages per automatic search" pages. Keep this on unless the client has no subdomains to protect.`,
    example: true,
    exampleLabel: GEP,
  },
  {
    key: "riskySubdomainWords",
    type: "list",
    label: "Risky subdomain words",
    section: "Leaked subdomains",
    placeholder: DEFAULT_RISKY_WORDS.join("\n"),
    help: "One per line. Searched for in the client's domains; a subdomain containing one gets a higher severity.",
    guide: `Words that show a subdomain was never meant to be public. Severity:

• Critical: test servers (dev, uat, staging, stage, test, qa, sandbox, preprod) and login servers (auth, idp, sts, sso, login).
• High: internal services (api, admin, internal), and any word you add here that is not in the Critical list.
• Medium: any other unapproved subdomain.

Add the client's own naming habits. For GEP, the removals in Search Console (smartstaging-auth, webuat, smart-idp, smart-sts, prod.smartwopi) suggest adding "wopi" and "partner".`,
    example: [...DEFAULT_RISKY_WORDS, "wopi", "partner"],
    exampleLabel: GEP,
  },

  // ── Junk & scam detection ──
  {
    key: "scanForJunk",
    type: "boolean",
    label: "Search for junk & scam sites",
    section: "Junk & scam detection",
    help: "Adds the searches below for every brand name: the places where phishing, fake helplines and fake job offers appear.",
    guide: `Junk sites rarely appear on a plain brand search. They show up where people are about to act: logging in, calling support, applying for a job, downloading an app.

Every external result is then scored with free rule checks (brand name in the domain, login wording, adult or gambling words, phone numbers next to "customer care", fee-charging job offers, download/crack wording, cheap domain endings). Only results scoring Medium or above trigger an alert; the rest are listed as "not alarming".

Needs at least one brand name.`,
    example: true,
    exampleLabel: GEP,
  },
  {
    key: "junkQueryTemplates",
    type: "list",
    label: "Junk & scam searches",
    section: "Junk & scam detection",
    placeholder: DEFAULT_JUNK_TEMPLATES.join("\n"),
    help: "One per line; {brand} is replaced by each brand name.",
    guide: `Each line becomes one search per brand name. With 2 brand names and 5 lines, that is 10 searches.

Add searches for things the client's customers actually do. For GEP, suppliers log in to the "GEP Business Network", so "{brand} business network login" is worth adding.`,
    example: [...DEFAULT_JUNK_TEMPLATES, "{brand} business network login"],
    exampleLabel: GEP,
  },
  {
    key: "extraQueryPages",
    type: "number",
    label: "Pages per automatic search",
    section: "Junk & scam detection",
    min: 1,
    max: MAX_AUTO_PAGES,
    help: "Google result pages for each subdomain and junk search (10 results each, one Serper credit per page).",
    guide: "2 is a good default: leaks and scams that matter usually rank in the first 20 results. The monitor page shows the exact searches and the worst-case credits per run.",
    example: 2,
    exampleLabel: GEP,
  },
  {
    key: "aiTriage",
    type: "boolean",
    label: "AI review of external results",
    section: "Junk & scam detection",
    help: "Claude reads each external result and decides: legitimate, unrelated, competitor, phishing, scam, adult/gambling… Needs ANTHROPIC_API_KEY.",
    guide: `Rule checks catch obvious junk but cannot tell Gartner from a fake review site, or Medicare's "GEP" from the client. The AI review reads the title, snippet and address of each external result, using "What the client does", and gives a category, a risk score and a one-line reason.

Legitimate coverage and unrelated meanings are then dropped to "not alarming"; real threats are raised.

Costs a few cents to about 20 cents per run, depending on how many results there are. Requires ANTHROPIC_API_KEY on the server. If it is missing or the AI is unavailable, the run carries on with rule checks only.`,
    example: true,
    exampleLabel: GEP,
  },

  // ── What is allowed ──
  {
    key: "primaryDomain",
    type: "text",
    label: "Primary domain",
    section: "What is allowed",
    required: true,
    placeholder: "gep.com",
    help: "The client's root domain. The bare domain and www are always allowed.",
    guide: "The client's main website domain, without https:// or www. Every other subdomain of it is checked as a possible leak.",
    example: "gep.com",
    exampleLabel: GEP,
  },
  {
    key: "allowedSubdomains",
    type: "list",
    label: "Allowed subdomains",
    section: "What is allowed",
    placeholder: "events.gep.com\neurope.gep.com\n*.docs.gep.com",
    help: "Public subdomains that are fine in Google. Exact hosts, or *.name.domain.com for everything under it.",
    guide: `List every subdomain that is meant to be public. Anything else found in Google is reported as an unapproved subdomain.

Start with what the first run finds: if it reports events.gep.com and that is GEP's real events site, add it here (or press "Approve site" on the finding). Allowed subdomains are also left out of the "new hosts" search, so they no longer use up result slots.`,
    example: ["events.gep.com", "europe.gep.com"],
    exampleLabel: GEP,
  },
  {
    key: "allowAllSubdomains",
    type: "boolean",
    label: "Allow every subdomain",
    section: "What is allowed",
    help: "Turns off subdomain-leak detection; only external sites are checked.",
    guide: "Leave this off for clients like GEP that have staging and login servers to protect. Turn it on only for a client whose subdomains are all public.",
    example: false,
    exampleLabel: GEP,
  },
  {
    key: "sisterDomains",
    type: "list",
    label: "Sister domains",
    section: "What is allowed",
    placeholder: "smartbygep.com",
    help: "Other domains the client owns. Their subdomains are searched and checked like the primary domain's.",
    guide: "Other root domains owned by the client, e.g. product or regional domains. They get their own subdomain searches, which adds Serper credits per run.",
    example: ["smartbygep.com"],
    exampleLabel: GEP,
  },
  {
    key: "approvedThirdPartyDomains",
    type: "list",
    label: "Approved third-party sites",
    section: "What is allowed",
    placeholder: "linkedin.com\ngartner.com\ncapterra.com",
    help: "External sites that may rank for the brand: profiles, review sites, news. Their subdomains are allowed too.",
    guide: `Sites that are expected to mention the client: its social profiles, analyst and review sites, major news sites, customers' supplier portals.

You don't need to list everything up front. After a run, press "Approve site" on a legitimate result and it is never reported again.`,
    example: ["linkedin.com", "wikipedia.org", "youtube.com", "facebook.com", "x.com", "gartner.com", "capterra.com", "g2.com", "bloomberg.com"],
    exampleLabel: GEP,
  },
];
