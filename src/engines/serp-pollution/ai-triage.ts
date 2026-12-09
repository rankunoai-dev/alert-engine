import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod/v4";
import type { Logger } from "@/core/logger";
import type { ExternalCategory } from "./risk";

/**
 * Optional AI review of external SERP results with Claude.
 *
 * Rules (risk.ts) can't tell Gartner from a fake review site, or Medicare's
 * "GEP" from the client. Claude reads each result's title, snippet and URL,
 * with the client's own description, and returns a category, a 0–100 risk and
 * a one-line reason. Results go in batches; output is schema-validated.
 *
 * Never throws: on any failure the run continues with rule checks only, and
 * the problem is reported in `note`.
 */
export const AI_CATEGORIES = [
  "phishing",
  "impersonation",
  "adult_gambling",
  "hacked_spam",
  "scam_support",
  "job_scam",
  "malware_download",
  "negative_reputation",
  "competitor",
  "low_quality",
  "legitimate",
  "unrelated",
] as const satisfies readonly ExternalCategory[];

const VerdictsSchema = z.object({
  verdicts: z.array(
    z.object({
      id: z.number(),
      about_brand: z.enum(["yes", "no", "unclear"]),
      category: z.enum(AI_CATEGORIES),
      risk: z.number(),
      reason: z.string(),
    }),
  ),
});

export interface AiItem {
  id: number;
  url: string;
  domain: string;
  title: string;
  snippet: string;
  query: string;
  ruleFlags: string[];
}

export interface AiVerdict {
  aboutBrand: "yes" | "no" | "unclear";
  category: (typeof AI_CATEGORIES)[number];
  risk: number;
  reason: string;
}

export interface AiTriageResult {
  verdicts: Map<number, AiVerdict>;
  /** Human-readable status for the run summary. */
  note: string;
}

const BATCH_SIZE = 40;

function systemPrompt(brand: { names: string[]; description: string; ownedDomains: string[] }): string {
  return `You review Google search results for a brand-protection service. For each result, decide whether it is a threat to the client brand below, or harmless.

Client brand names: ${brand.names.join(", ") || "(not given)"}
Client's own domains (already excluded from the results): ${brand.ownedDomains.join(", ")}
About the client: ${brand.description || "(no description given; infer from the brand names and domains)"}

Categories:
- legitimate: genuine coverage of the client: news, analyst and review sites, directories, job boards, social profiles, customers' or partners' supplier portals, honest discussions. Risk 0–15.
- unrelated: about something else that shares the name (another organisation, a medical or technical term). Risk 0–5.
- competitor: a competitor or vendor page targeting the brand (comparisons, "alternatives", "vs"). Risk 25–40.
- negative_reputation: complaint, "scam" or attack pages about the client. Risk 30–60.
- low_quality: thin, scraped or auto-generated pages using the brand for traffic. Risk 25–50.
- impersonation: a site pretending to be the client or using its name in the domain without being the client. Risk 60–90.
- phishing: fake login, portal or account pages for the client's products. Risk 80–100.
- scam_support: fake customer-care or helpline numbers for the client. Risk 70–95.
- job_scam: fake job offers or recruitment in the client's name, especially asking for fees. Risk 70–95.
- malware_download: cracked, modded or unofficial downloads of the client's software. Risk 60–90.
- adult_gambling: adult, casino or gambling content using the client's name. Risk 80–100.
- hacked_spam: a hacked or spam site stuffing the brand name into unrelated content. Risk 60–90.

about_brand: "yes" if the page is about the client company or its products, "no" if not, "unclear" if you can't tell.
rule_flags are hints from simple keyword rules; they can be wrong.
Give a one-sentence reason a non-technical reader understands. Return exactly one verdict per input id.`;
}

export async function triageWithClaude(
  items: AiItem[],
  opts: {
    apiKey: string;
    model: string;
    brand: { names: string[]; description: string; ownedDomains: string[] };
    signal: AbortSignal;
    logger: Logger;
  },
): Promise<AiTriageResult> {
  const verdicts = new Map<number, AiVerdict>();
  if (!items.length) return { verdicts, note: "No external results to review" };

  const client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 2, timeout: 180_000 });
  const system = systemPrompt(opts.brand);
  const problems: string[] = [];

  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    if (opts.signal.aborted) {
      problems.push("run timed out before every result was reviewed");
      break;
    }
    const batch = items.slice(i, i + BATCH_SIZE);
    const payload = batch.map((it) => ({
      id: it.id,
      url: it.url,
      domain: it.domain,
      title: it.title,
      snippet: it.snippet,
      search: it.query,
      rule_flags: it.ruleFlags,
    }));
    try {
      const response = await client.beta.messages.parse(
        {
          model: opts.model,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "low", format: betaZodOutputFormat(VerdictsSchema) },
          system,
          messages: [{ role: "user", content: `Review these ${batch.length} results:\n${JSON.stringify(payload, null, 1)}` }],
        },
        { signal: opts.signal },
      );
      if (response.stop_reason === "refusal") {
        problems.push(`a batch of ${batch.length} was declined`);
        continue;
      }
      if (response.stop_reason === "max_tokens") problems.push(`a batch of ${batch.length} was cut short`);
      const parsed = response.parsed_output;
      if (!parsed) {
        problems.push(`a batch of ${batch.length} returned no usable answer`);
        continue;
      }
      const ids = new Set(batch.map((b) => b.id));
      for (const v of parsed.verdicts) {
        if (!ids.has(v.id)) continue;
        verdicts.set(v.id, {
          aboutBrand: v.about_brand,
          category: v.category,
          risk: Math.max(0, Math.min(100, Math.round(v.risk))),
          reason: v.reason.slice(0, 300),
        });
      }
    } catch (err) {
      const message =
        err instanceof Anthropic.AuthenticationError
          ? "the API key was rejected (check ANTHROPIC_API_KEY)"
          : err instanceof Anthropic.RateLimitError
            ? "rate limited by the Claude API"
            : err instanceof Anthropic.APIError
              ? `Claude API error ${err.status ?? ""}`.trim()
              : err instanceof Error
                ? err.message
                : String(err);
      opts.logger.warn("ai triage batch failed", { error: message, batchSize: batch.length });
      problems.push(message);
      // An auth problem will fail every batch: stop early.
      if (err instanceof Anthropic.AuthenticationError) break;
    }
  }

  const reviewed = verdicts.size;
  const note = problems.length
    ? `${reviewed} of ${items.length} reviewed by ${opts.model}; rule checks used for the rest (${[...new Set(problems)].join("; ")})`
    : `${reviewed} results reviewed by ${opts.model}`;
  return { verdicts, note };
}
