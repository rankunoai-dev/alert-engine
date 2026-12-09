import { beforeEach, describe, expect, it, vi } from "vitest";
import { BudgetExceededError, IntegrationError } from "@/core/errors";
import { CallBudget, SerperClient, scanQuery } from "@/engines/serp-pollution/serper";
import { organicPage, serperFetch, silentLogger } from "./helpers";

const signal = new AbortController().signal;
const tenLinks = (prefix: string) => Array.from({ length: 10 }, (_, i) => `https://${prefix}${i}.com/`);

describe("Serper client: multi-page scan", () => {
  let budget: CallBudget;
  beforeEach(() => {
    budget = new CallBudget(100);
  });

  it("aggregates pages 1..maxPages with absolute positions", async () => {
    const fetchImpl = serperFetch({ "brand#1": organicPage(tenLinks("a")), "brand#2": organicPage(tenLinks("b")), "brand#3": organicPage(tenLinks("c")), "brand#4": organicPage(tenLinks("d")) });
    const client = new SerperClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });

    const scan = await scanQuery(client, { query: "brand", gl: "us", hl: "en", maxPages: 4 }, { signal, budget, logger: silentLogger });

    expect(scan.error).toBeUndefined();
    expect(scan.pages.map((p) => p.page)).toEqual([1, 2, 3, 4]);
    expect(scan.pages[1].results[0]).toMatchObject({ page: 2, pagePosition: 1, position: 11, link: "https://b0.com/" });
    expect(scan.pages[3].results[9].position).toBe(40);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(budget.used).toBe(4);

    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe("https://google.serper.dev/search");
    expect((init!.headers as Record<string, string>)["X-API-KEY"]).toBe("k");
    expect(JSON.parse(String(init!.body))).toEqual({ q: "brand", gl: "us", hl: "en", page: 1, num: 10 });
  });

  it("stops early when a page comes back empty", async () => {
    const fetchImpl = serperFetch({ "brand#1": organicPage(tenLinks("a")), "brand#2": { organic: [] } });
    const client = new SerperClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    const scan = await scanQuery(client, { query: "brand", gl: "us", hl: "en", maxPages: 4 }, { signal, budget, logger: silentLogger });
    expect(scan.pages).toHaveLength(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("keeps earlier pages and reports an error when a later page fails", async () => {
    const fetchImpl = serperFetch({ "brand#1": organicPage(tenLinks("a")), "brand#2": { status: 400 } });
    const client = new SerperClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    const scan = await scanQuery(client, { query: "brand", gl: "us", hl: "en", maxPages: 4 }, { signal, budget, logger: silentLogger });
    expect(scan.pages).toHaveLength(1);
    expect(scan.error).toMatch(/page 2: Serper returned HTTP 400/);
  });

  it("retries 5xx / 429 responses with backoff, then succeeds", async () => {
    let calls = 0;
    const fetchImpl = vi.fn(async () => {
      calls += 1;
      if (calls < 3) return new Response("busy", { status: calls === 1 ? 503 : 429 });
      return new Response(JSON.stringify(organicPage(["https://x.com/"])), { status: 200 });
    });
    const client = new SerperClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch, baseDelayMs: 1 });
    const results = await client.searchPage({ q: "q", gl: "us", hl: "en", page: 1 }, signal, budget);
    expect(results).toHaveLength(1);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("does not retry an invalid API key", async () => {
    const fetchImpl = vi.fn(async () => new Response("no", { status: 401 }));
    const client = new SerperClient({ apiKey: "bad", fetchImpl: fetchImpl as unknown as typeof fetch, baseDelayMs: 1 });
    await expect(client.searchPage({ q: "q", gl: "us", hl: "en", page: 1 }, signal, budget)).rejects.toThrow(IntegrationError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects responses that do not match the expected shape", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ organic: [{ title: 1 }] }), { status: 200 }));
    const client = new SerperClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(client.searchPage({ q: "q", gl: "us", hl: "en", page: 1 }, signal, budget)).rejects.toThrow(/unexpected response/);
  });

  it("enforces the per-run call budget", async () => {
    const fetchImpl = serperFetch({ "brand#1": organicPage(tenLinks("a")), "brand#2": organicPage(tenLinks("b")) });
    const client = new SerperClient({ apiKey: "k", fetchImpl: fetchImpl as unknown as typeof fetch });
    const small = new CallBudget(1);
    const scan = await scanQuery(client, { query: "brand", gl: "us", hl: "en", maxPages: 4 }, { signal, budget: small, logger: silentLogger });
    expect(scan.pages).toHaveLength(1);
    expect(scan.error).toMatch(/call limit of 1/);
    expect(() => small.take()).toThrow(BudgetExceededError);
  });
});
