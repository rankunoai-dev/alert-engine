import { z } from "zod";
import { BudgetExceededError, IntegrationError, errorMessage } from "@/core/errors";
import type { Logger } from "@/core/logger";

/**
 * Real-time Google results from Serper.dev, one request per results page.
 * Every response is validated with zod before use.
 */
export const SERPER_ENDPOINT = "https://google.serper.dev/search";
export const RESULTS_PER_PAGE = 10;

const organicSchema = z
  .object({
    title: z.string().default(""),
    link: z.string(),
    snippet: z.string().optional(),
    position: z.number().optional(),
  })
  .passthrough();

const responseSchema = z
  .object({
    organic: z.array(organicSchema).default([]),
  })
  .passthrough();

export interface OrganicResult {
  title: string;
  link: string;
  snippet?: string;
  /** 1-based rank on this page. */
  pagePosition: number;
  /** 1-based rank across all pages: (page - 1) * 10 + pagePosition. */
  position: number;
  page: number;
}

export interface SerperPage {
  page: number;
  results: OrganicResult[];
}

/** Shared per-run cap on Serper requests (the cost guard). */
export class CallBudget {
  used = 0;
  constructor(readonly limit: number) {}

  take(): void {
    if (this.used >= this.limit) {
      throw new BudgetExceededError(`Serper call limit of ${this.limit} per run reached (SERPER_MAX_CALLS_PER_RUN)`);
    }
    this.used += 1;
  }
}

export interface SerperClientOptions {
  apiKey: string;
  fetchImpl?: typeof fetch;
  /** Retries after the first attempt, for 429 / 5xx / network errors. */
  maxRetries?: number;
  timeoutMs?: number;
  baseDelayMs?: number;
}

export interface SearchParams {
  q: string;
  gl: string;
  hl: string;
  page: number;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export class SerperClient {
  private readonly fetchImpl: typeof fetch;
  private readonly maxRetries: number;
  private readonly timeoutMs: number;
  private readonly baseDelayMs: number;

  constructor(private readonly opts: SerperClientOptions) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.maxRetries = opts.maxRetries ?? 2;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.baseDelayMs = opts.baseDelayMs ?? 1_000;
  }

  /** Fetches one results page. Retries transient failures with backoff. */
  async searchPage(params: SearchParams, signal: AbortSignal, budget: CallBudget): Promise<OrganicResult[]> {
    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) await sleep(this.baseDelayMs * 2 ** (attempt - 1), signal);
      budget.take();
      try {
        return await this.request(params, signal);
      } catch (err) {
        lastError = err;
        const retryable = err instanceof IntegrationError && err.retryable;
        if (!retryable || signal.aborted) throw err;
      }
    }
    throw lastError;
  }

  private async request(params: SearchParams, signal: AbortSignal): Promise<OrganicResult[]> {
    let res: Response;
    try {
      res = await this.fetchImpl(SERPER_ENDPOINT, {
        method: "POST",
        headers: { "X-API-KEY": this.opts.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify({ q: params.q, gl: params.gl, hl: params.hl, page: params.page, num: RESULTS_PER_PAGE }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]),
      });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new IntegrationError(`Serper request failed: ${errorMessage(err)}`, { retryable: true, cause: err });
    }

    if (res.status === 401 || res.status === 403) {
      throw new IntegrationError("Serper rejected the API key (check SERPER_API_KEY and remaining credits)");
    }
    if (res.status === 429 || res.status >= 500) {
      throw new IntegrationError(`Serper returned HTTP ${res.status}`, { retryable: true });
    }
    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 200);
      throw new IntegrationError(`Serper returned HTTP ${res.status}: ${body}`);
    }

    const parsed = responseSchema.safeParse(await res.json().catch(() => null));
    if (!parsed.success) throw new IntegrationError("Serper returned an unexpected response shape");

    return parsed.data.organic.map((r, i) => ({
      title: r.title,
      link: r.link,
      snippet: r.snippet,
      pagePosition: i + 1,
      position: (params.page - 1) * RESULTS_PER_PAGE + i + 1,
      page: params.page,
    }));
  }
}

export interface QueryScan {
  query: string;
  pages: SerperPage[];
  /** Set when the scan stopped early because of an error. */
  error?: string;
}

/**
 * Scans pages 1..maxPages for one query. Stops early when a page comes back
 * empty (end of results). On an error, keeps the pages already fetched and
 * reports the error instead of throwing, so other queries can still run.
 */
export async function scanQuery(
  client: SerperClient,
  input: { query: string; gl: string; hl: string; maxPages: number },
  deps: { signal: AbortSignal; budget: CallBudget; logger: Logger },
): Promise<QueryScan> {
  const pages: SerperPage[] = [];
  for (let page = 1; page <= input.maxPages; page++) {
    try {
      const results = await client.searchPage({ q: input.query, gl: input.gl, hl: input.hl, page }, deps.signal, deps.budget);
      pages.push({ page, results });
      if (results.length === 0) break;
    } catch (err) {
      const message = deps.signal.aborted ? "run timed out" : errorMessage(err);
      deps.logger.warn("serper page failed", { query: input.query, page, error: message });
      return { query: input.query, pages, error: `page ${page}: ${message}` };
    }
  }
  return { query: input.query, pages };
}
