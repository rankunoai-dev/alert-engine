import { describe, expect, it } from "vitest";
import { serpPollutionConfigSchema } from "@/engines/serp-pollution/config";
import { normalizeHostInput, parseResultUrl } from "@/engines/serp-pollution/hostname";

describe("hostname helpers", () => {
  it("normalises pasted URLs and hosts", () => {
    expect(normalizeHostInput("https://www.GEP.com/path?q=1", { stripWww: true })).toBe("gep.com");
    expect(normalizeHostInput("blog.gep.com.")).toBe("blog.gep.com");
    expect(normalizeHostInput("*.docs.gep.com", { allowWildcard: true })).toBe("*.docs.gep.com");
    expect(normalizeHostInput("*.docs.gep.com")).toBeNull();
    expect(normalizeHostInput("not a domain")).toBeNull();
    expect(normalizeHostInput("localhost")).toBeNull();
  });

  it("parses result URLs into hostname + normalised URL", () => {
    expect(parseResultUrl("https://Spam.IO/page/#frag")).toEqual({ hostname: "spam.io", normalizedUrl: "https://spam.io/page" });
    expect(parseResultUrl("https://spam.io/")).toEqual({ hostname: "spam.io", normalizedUrl: "https://spam.io/" });
    expect(parseResultUrl("ftp://x.com/file")).toBeNull();
    expect(parseResultUrl("garbage")).toBeNull();
  });
});

describe("serp-pollution config schema", () => {
  it("normalises, dedupes and fills defaults", () => {
    const parsed = serpPollutionConfigSchema.parse({
      queries: [" gep software ", "gep software", "", "gep smart"],
      primaryDomain: "https://www.gep.com/",
      allowedSubdomains: ["Blog.gep.com", "*.docs.gep.com"],
      sisterDomains: ["www.smartbygep.com"],
      approvedThirdPartyDomains: ["https://linkedin.com", "linkedin.com"],
    });
    expect(parsed).toMatchObject({
      queries: ["gep software", "gep smart"],
      gl: "us",
      hl: "en",
      maxPages: 4,
      primaryDomain: "gep.com",
      allowedSubdomains: ["blog.gep.com", "*.docs.gep.com"],
      allowAllSubdomains: false,
      sisterDomains: ["smartbygep.com"],
      approvedThirdPartyDomains: ["linkedin.com"],
      // New detection is on by default; the AI review is opt-in.
      brandTerms: [],
      autoSubdomainSearch: true,
      scanForJunk: true,
      extraQueryPages: 2,
      aiTriage: false,
    });
    expect(parsed.riskySubdomainWords).toEqual(expect.arrayContaining(["dev", "uat", "staging", "auth", "idp", "sts", "sso", "login", "api", "admin"]));
    expect(parsed.junkQueryTemplates.every((t) => t.includes("{brand}"))).toBe(true);
  });

  it("rejects bad domains, page counts out of range and junk searches without {brand}", () => {
    const res = serpPollutionConfigSchema.safeParse({
      primaryDomain: "???",
      maxPages: 50,
      sisterDomains: ["bad domain"],
      junkQueryTemplates: ["no placeholder"],
    });
    expect(res.success).toBe(false);
    const paths = res.error!.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(["primaryDomain", "maxPages", "sisterDomains", "junkQueryTemplates"]));
  });
});
