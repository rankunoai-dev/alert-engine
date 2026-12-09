import type { Severity } from "@/engines/types";

/**
 * Free, deterministic risk rules for SERP results.
 *
 *  - subdomainRisk(): how dangerous a leaked subdomain looks, from its name.
 *  - assessExternal(): signals that an external result is junk, a scam or
 *    impersonation, from its domain, title, snippet and address.
 *
 * Scores are 0–100 and map to severities with scoreToSeverity(). The optional
 * AI review (ai-triage.ts) can override the result; these rules are the floor.
 */

// ── Domains ────────────────────────────────────────────────────────────────

/** Two-label public suffixes common in SERPs (a full Public Suffix List is overkill here). */
const MULTI_PART_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au",
  "co.in", "net.in", "org.in", "gov.in", "ac.in", "firm.in", "gen.in", "ind.in",
  "co.jp", "or.jp", "ne.jp", "ac.jp", "co.nz", "org.nz", "co.za", "org.za",
  "com.br", "com.mx", "com.ar", "com.co", "com.sg", "com.my", "com.ph", "com.hk", "com.tw", "com.cn",
  "com.tr", "com.sa", "com.eg", "com.pk", "com.ng", "co.kr", "co.id", "co.th", "com.vn",
]);

/** "news.bbc.co.uk" → "bbc.co.uk"; "in.linkedin.com" → "linkedin.com". */
export function registrableDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, "").split(".");
  if (labels.length <= 2) return labels.join(".");
  const lastTwo = labels.slice(-2).join(".");
  return MULTI_PART_SUFFIXES.has(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

/** The name part of a registrable domain: "gep-smart-login.xyz" → "gep-smart-login". */
function domainLabel(host: string): string {
  const reg = registrableDomain(host);
  return reg.slice(0, reg.indexOf(".") === -1 ? undefined : reg.indexOf("."));
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// ── Subdomains ─────────────────────────────────────────────────────────────

const NON_PROD = ["dev", "develop", "development", "uat", "staging", "stage", "stg", "test", "testing", "qa", "sandbox", "sbx", "preprod", "sit", "perf"];
const IDENTITY = ["auth", "idp", "sts", "sso", "login", "signin", "adfs", "okta", "oauth", "saml", "identity", "iam"];
const INTERNAL = ["api", "admin", "internal", "intranet", "wopi", "mgmt", "jenkins", "gitlab", "git", "jira", "grafana", "kibana", "vpn", "db", "sql", "ftp", "cpanel", "webmail", "backup", "legacy", "old", "beta", "demo", "partner"];

function tokenMatches(token: string, word: string): boolean {
  if (token === word) return true;
  if (word.length >= 3 && (token.startsWith(word) || token.endsWith(word))) return true;
  return word.length >= 5 && token.includes(word);
}

export interface SubdomainRisk {
  severity: Severity;
  reason: string;
}

/**
 * "smartstaging-auth.gep.com" under "gep.com" → Critical, login server.
 * Words the user added to riskySubdomainWords that are not built in count as High.
 */
export function subdomainRisk(host: string, ownedRoot: string, riskyWords: string[]): SubdomainRisk {
  const sub = host.slice(0, Math.max(0, host.length - ownedRoot.length - 1));
  const tokens = sub.split(/[.\-_]+/).filter(Boolean);
  const hit = (words: string[]) => words.find((w) => tokens.some((t) => tokenMatches(t, w)));

  const identity = hit(IDENTITY);
  if (identity) return { severity: "critical", reason: `Login / identity server visible in Google ("${identity}")` };
  const nonProd = hit(NON_PROD);
  if (nonProd) return { severity: "critical", reason: `Test / non-production server visible in Google ("${nonProd}")` };
  if (tokens.some((t) => /^www\d+$/.test(t))) return { severity: "high", reason: "Duplicate website mirror (www2, www3…)" };
  const internal = hit(INTERNAL);
  if (internal) return { severity: "high", reason: `Internal service visible in Google ("${internal}")` };
  const custom = hit(riskyWords.filter((w) => !NON_PROD.includes(w) && !IDENTITY.includes(w) && !INTERNAL.includes(w)));
  if (custom) return { severity: "high", reason: `Subdomain name contains the risky word "${custom}"` };
  return { severity: "warning", reason: "Subdomain not on the allowed list" };
}

// ── External sites ─────────────────────────────────────────────────────────

export type ExternalCategory =
  | "phishing"
  | "impersonation"
  | "adult_gambling"
  | "hacked_spam"
  | "scam_support"
  | "job_scam"
  | "malware_download"
  | "negative_reputation"
  | "competitor"
  | "low_quality"
  | "legitimate"
  | "unrelated"
  | "unknown";

export const CATEGORY_LABEL: Record<ExternalCategory, string> = {
  phishing: "Possible phishing / fake login",
  impersonation: "Uses the brand name in its domain",
  adult_gambling: "Adult / gambling content",
  hacked_spam: "Spam or hacked site",
  scam_support: "Fake helpline / support scam",
  job_scam: "Fake job offer",
  malware_download: "Suspicious download",
  negative_reputation: "Negative / complaint content",
  competitor: "Competitor using the brand",
  low_quality: "Low-quality site",
  legitimate: "Legitimate mention",
  unrelated: "Unrelated meaning of the name",
  unknown: "Unreviewed external site",
};

/** Big, reputable sites that mention brands legitimately. Rules alone treat them as low risk. */
const REPUTABLE = new Set([
  "linkedin.com", "facebook.com", "x.com", "twitter.com", "instagram.com", "youtube.com", "reddit.com", "quora.com", "medium.com",
  "wikipedia.org", "crunchbase.com", "bloomberg.com", "reuters.com", "forbes.com", "yahoo.com", "cnbc.com", "wsj.com", "ft.com",
  "prnewswire.com", "businesswire.com", "globenewswire.com", "gartner.com", "forrester.com", "idc.com", "g2.com", "capterra.com",
  "softwareadvice.com", "getapp.com", "trustradius.com", "glassdoor.com", "indeed.com", "naukri.com", "ambitionbox.com",
  "zoominfo.com", "microsoft.com", "google.com", "apple.com", "amazon.com", "github.com", "sap.com", "oracle.com",
]);

const SUSPICIOUS_TLDS = new Set(["xyz", "top", "icu", "buzz", "click", "monster", "rest", "cfd", "sbs", "cyou", "lol", "quest", "zip", "mov", "gq", "cf", "tk", "ml", "ga", "work", "loan", "win", "bid"]);

interface Rule {
  category: ExternalCategory;
  weight: number;
  reason: string;
  test: (t: { text: string; titleUrl: string }) => boolean;
}

const words = (list: string) => new RegExp(`\\b(${list})\\b`, "i");
const ADULT = words("porn|porno|xxx|sex|escort|escorts|nude|nudes|hentai|camgirl|onlyfans|adult video");
const GAMBLING = words("casino|casinos|slot|slots|betting|bet365|gambling|poker|togel|judi|jackpot|sportsbook");
const PHARMA = words("viagra|cialis|levitra|pharmacy|tramadol|xanax|cbd gummies");
const PHONE = /(\+?\d[\d\s().-]{8,}\d)/;
const CARE = words("customer care|customer service number|helpline|help line|support number|toll[- ]free|contact number|call now|phone number");
const JOB = words("offer letter|job offer|hiring now|recruitment|work from home|data entry");
const FEE = words("registration fee|processing fee|security deposit|refundable deposit|pay (?:a |the )?fee|joining fee|training fee");
const DOWNLOAD = words("mod apk|apk|crack|cracked|keygen|free download|download free|torrent");
const NEGATIVE = words("scam|scams|fraud|complaint|complaints|lawsuit|rip[- ]?off|fake|beware");
const COMPETITOR = words("alternatives?|competitors?|vs\\.?|versus|compared|comparison");
const LOGIN = words("log ?in|sign ?in|password|account access|verify your account|portal login");

const RULES: Rule[] = [
  { category: "adult_gambling", weight: 80, reason: "Adult content words", test: ({ text }) => ADULT.test(text) },
  { category: "adult_gambling", weight: 80, reason: "Gambling / casino words", test: ({ text }) => GAMBLING.test(text) },
  { category: "hacked_spam", weight: 70, reason: "Pharma spam words", test: ({ text }) => PHARMA.test(text) },
  { category: "scam_support", weight: 60, reason: "Phone number next to customer-care wording", test: ({ text }) => PHONE.test(text) && CARE.test(text) },
  { category: "job_scam", weight: 50, reason: "Job offer asking for a fee", test: ({ text }) => FEE.test(text) },
  { category: "job_scam", weight: 15, reason: "Recruitment / job-offer wording", test: ({ text }) => JOB.test(text) },
  { category: "malware_download", weight: 50, reason: "APK / crack / free-download wording", test: ({ text }) => DOWNLOAD.test(text) },
  { category: "negative_reputation", weight: 30, reason: "Scam / fraud / complaint wording", test: ({ text }) => NEGATIVE.test(text) },
  { category: "competitor", weight: 25, reason: "Comparison / alternatives page", test: ({ titleUrl }) => COMPETITOR.test(titleUrl) },
  { category: "phishing", weight: 25, reason: "Login / password wording on a non-client site", test: ({ titleUrl }) => LOGIN.test(titleUrl) },
];

export interface ExternalInput {
  hostname: string;
  url: string;
  title: string;
  snippet: string;
}

export interface ExternalContext {
  /** Lowercase brand names with spaces and punctuation removed: "gepsmart". */
  brandTokens: string[];
  /** Name part of the client's own domains: "gep", "smartbygep". */
  ownedLabels: string[];
}

export interface ExternalAssessment {
  score: number;
  category: ExternalCategory;
  reasons: string[];
}

export function brandTokens(brandTerms: string[]): string[] {
  return [...new Set(brandTerms.map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, "")).filter((t) => t.length >= 3))];
}

export function assessExternal(input: ExternalInput, ctx: ExternalContext): ExternalAssessment {
  let path = "";
  try {
    const u = new URL(input.url);
    path = decodeURIComponent(u.pathname + u.search).replace(/[/_+-]+/g, " ");
  } catch {
    // keep empty
  }
  const text = `${input.title} ${input.snippet} ${path}`;
  const titleUrl = `${input.title} ${path}`;
  const reg = registrableDomain(input.hostname);
  const label = domainLabel(input.hostname);
  const flatLabel = label.replace(/[^a-z0-9]/g, "");
  const tld = reg.split(".").pop() ?? "";

  const hits: { category: ExternalCategory; weight: number; reason: string }[] = RULES.filter((r) => r.test({ text, titleUrl }));

  const brandInDomain = ctx.brandTokens.find((b) => flatLabel.includes(b));
  if (brandInDomain) {
    hits.push({ category: "impersonation", weight: 30, reason: `Brand name "${brandInDomain}" in a domain the client doesn't own` });
    if (LOGIN.test(titleUrl)) hits.push({ category: "phishing", weight: 30, reason: "Brand-named domain with a login page" });
  }
  const typo = ctx.ownedLabels.find((o) => o.length >= 5 && flatLabel !== o && levenshtein(flatLabel, o) === 1);
  if (typo) hits.push({ category: "impersonation", weight: 60, reason: `Look-alike of the client's domain "${typo}" (one character different)` });
  if (SUSPICIOUS_TLDS.has(tld)) hits.push({ category: "low_quality", weight: 20, reason: `Domain ending .${tld} is often used for spam` });
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(input.hostname)) hits.push({ category: "low_quality", weight: 30, reason: "Bare IP address instead of a domain" });

  let score = Math.min(100, hits.reduce((s, h) => s + h.weight, 0));
  let category: ExternalCategory = hits.length ? [...hits].sort((a, b) => b.weight - a.weight)[0].category : "unknown";
  const reasons = hits.map((h) => h.reason);

  if (REPUTABLE.has(reg) && score < 70) {
    score = Math.min(score, 15);
    category = "legitimate";
    reasons.unshift("Well-known reputable site");
  }
  return { score, category, reasons };
}

export function scoreToSeverity(score: number): Severity {
  if (score >= 70) return "critical";
  if (score >= 45) return "high";
  if (score >= 25) return "warning";
  return "info";
}
