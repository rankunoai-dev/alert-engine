import { vi } from "vitest";
import { createLogger } from "@/core/logger";

export const silentLogger = createLogger("test");

export function organicPage(links: string[]) {
  return { organic: links.map((link, i) => ({ title: `Title ${link}`, link, snippet: "s", position: i + 1 })) };
}

/** A fetch mock that answers Serper requests from a (query, page) → response table. */
export function serperFetch(table: Record<string, unknown | { status: number }>) {
  return vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    const entry = table[`${body.q}#${body.page}`];
    if (entry && typeof entry === "object" && "status" in entry) {
      return new Response("error", { status: (entry as { status: number }).status });
    }
    return new Response(JSON.stringify(entry ?? { organic: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
}
