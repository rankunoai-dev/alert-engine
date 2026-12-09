/**
 * Serper sometimes returns a Google redirect instead of the result's real URL:
 *
 *   https://www.google.com/url?q=https://real.example/page&...     (readable)
 *   https://www.google.com/goto?url=CAESZQHEIk...&gsessionid=...   (opaque)
 *
 * Left as-is, every such result looks like "www.google.com": a false external
 * finding that also hides the real host. For example, a site: query's leaked
 * businessnetworkdev.gep.com came back this way. This module recovers the real
 * URL: by reading the query string when it is there, otherwise by asking Google
 * for the redirect target (no redirect is followed; no page is downloaded).
 */

const GOOGLE_HOST = /^(www\.)?google\.[a-z.]+$/i;

export function isGoogleRedirect(link: string): boolean {
  try {
    const u = new URL(link);
    return GOOGLE_HOST.test(u.hostname) && (u.pathname === "/url" || u.pathname === "/goto");
  } catch {
    return false;
  }
}

function httpUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** The target URL if it is readable from the link itself, without a request. */
export function decodeGoogleRedirect(link: string): string | null {
  const u = new URL(link);
  return httpUrl(u.searchParams.get("q")) ?? httpUrl(u.searchParams.get("url"));
}

export interface RedirectResolver {
  /** The real URL, or null if it could not be recovered. */
  resolve(link: string): Promise<string | null>;
}

/**
 * One resolver per run: caches results, so a link seen in several queries is
 * looked up once. Lookups time out after `timeoutMs` and never throw.
 */
export function createRedirectResolver(opts: { signal: AbortSignal; fetchImpl?: typeof fetch; timeoutMs?: number }): RedirectResolver {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const cache = new Map<string, Promise<string | null>>();

  async function lookup(link: string): Promise<string | null> {
    const decoded = decodeGoogleRedirect(link);
    if (decoded && !isGoogleRedirect(decoded)) return decoded;
    try {
      const res = await fetchImpl(link, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; RankUnoAlertEngine/1.0)" },
        signal: AbortSignal.any([opts.signal, AbortSignal.timeout(opts.timeoutMs ?? 10_000)]),
      });
      await res.body?.cancel().catch(() => undefined);
      const target = httpUrl(res.headers.get("location"));
      return target && !isGoogleRedirect(target) ? target : null;
    } catch {
      return null;
    }
  }

  return {
    resolve(link) {
      let p = cache.get(link);
      if (!p) {
        p = lookup(link);
        cache.set(link, p);
      }
      return p;
    },
  };
}
