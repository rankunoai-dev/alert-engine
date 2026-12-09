/**
 * Hostname helpers shared by the config schema and the matcher.
 */

const HOST_RE = /^(\*\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

/** Lowercase and drop a trailing dot. */
export function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, "");
}

export function stripWww(host: string): string {
  return host.startsWith("www.") ? host.slice(4) : host;
}

/** True when `host` is `domain` itself or any subdomain of it. */
export function isSameOrSubdomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Turns user input such as "https://www.Example.com/path", "example.com" or
 * "*.docs.example.com" into a bare lowercase hostname (or wildcard pattern).
 * Returns null when the input is not a valid hostname.
 */
export function normalizeHostInput(raw: string, opts: { allowWildcard?: boolean; stripWww?: boolean } = {}): string | null {
  let value = raw.trim().toLowerCase();
  if (!value) return null;

  let wildcard = false;
  if (value.startsWith("*.")) {
    if (!opts.allowWildcard) return null;
    wildcard = true;
    value = value.slice(2);
  }

  try {
    // Lets URL do the parsing (scheme, path, port, IDN → punycode).
    value = new URL(value.includes("://") ? value : `http://${value}`).hostname;
  } catch {
    return null;
  }
  value = normalizeHost(value);
  if (opts.stripWww && !wildcard) value = stripWww(value);

  const result = wildcard ? `*.${value}` : value;
  return HOST_RE.test(result) ? result : null;
}

export interface ParsedResultUrl {
  hostname: string;
  /** URL without fragment and trailing slash; the identity used in fingerprints. */
  normalizedUrl: string;
}

/** Parses an organic result link. Returns null for non-http(s) or invalid links. */
export function parseResultUrl(link: string): ParsedResultUrl | null {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  url.hash = "";
  const hostname = normalizeHost(url.hostname);
  url.hostname = hostname;
  let normalizedUrl = url.toString();
  if (url.pathname !== "/" && normalizedUrl.endsWith("/") && !url.search) normalizedUrl = normalizedUrl.slice(0, -1);
  return { hostname, normalizedUrl };
}
