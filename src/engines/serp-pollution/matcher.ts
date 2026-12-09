import { isSameOrSubdomain, normalizeHost } from "./hostname";

/**
 * Decides whether a SERP result's hostname is allowed for a client, and if
 * not, what kind of finding it is.
 */
export interface AllowlistRules {
  primaryDomain: string;
  allowedSubdomains: string[];
  allowAllSubdomains: boolean;
  sisterDomains: string[];
  approvedThirdPartyDomains: string[];
}

export type FindingKind = "unapproved_subdomain" | "external_spam";

export type AllowReason = "primary_domain" | "sister_domain" | "allowed_subdomain" | "approved_third_party";

export type Verdict =
  | { allowed: true; reason: AllowReason }
  | { allowed: false; kind: FindingKind; ownedRoot?: string };

function matchesPattern(host: string, pattern: string): boolean {
  if (pattern.startsWith("*.")) return host.endsWith(pattern.slice(1));
  return host === pattern;
}

export function createMatcher(rules: AllowlistRules): (hostname: string) => Verdict {
  const owned = [
    { root: rules.primaryDomain, reason: "primary_domain" as const },
    ...rules.sisterDomains.map((root) => ({ root, reason: "sister_domain" as const })),
  ];

  return (rawHost) => {
    const host = normalizeHost(rawHost);

    // Explicit subdomain allowlist entries win, wherever they point.
    if (rules.allowedSubdomains.some((p) => matchesPattern(host, p))) {
      return { allowed: true, reason: "allowed_subdomain" };
    }

    for (const { root, reason } of owned) {
      if (host === root || host === `www.${root}`) return { allowed: true, reason };
      if (host.endsWith(`.${root}`)) {
        if (rules.allowAllSubdomains) return { allowed: true, reason: "allowed_subdomain" };
        return { allowed: false, kind: "unapproved_subdomain", ownedRoot: root };
      }
    }

    if (rules.approvedThirdPartyDomains.some((d) => isSameOrSubdomain(host, d))) {
      return { allowed: true, reason: "approved_third_party" };
    }

    return { allowed: false, kind: "external_spam" };
  };
}
