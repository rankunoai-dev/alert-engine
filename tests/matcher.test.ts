import { describe, expect, it } from "vitest";
import { createMatcher, type AllowlistRules } from "@/engines/serp-pollution/matcher";

const base: AllowlistRules = {
  primaryDomain: "gep.com",
  allowedSubdomains: ["blog.gep.com", "*.docs.gep.com"],
  allowAllSubdomains: false,
  sisterDomains: ["smartbygep.com"],
  approvedThirdPartyDomains: ["linkedin.com", "wikipedia.org", "g2.com"],
};

describe("serp-pollution matcher", () => {
  const match = createMatcher(base);

  it("allows the primary domain and its www host", () => {
    expect(match("gep.com")).toEqual({ allowed: true, reason: "primary_domain" });
    expect(match("WWW.GEP.COM")).toEqual({ allowed: true, reason: "primary_domain" });
  });

  it("allows exact and wildcard allowed subdomains", () => {
    expect(match("blog.gep.com")).toEqual({ allowed: true, reason: "allowed_subdomain" });
    expect(match("api.docs.gep.com")).toEqual({ allowed: true, reason: "allowed_subdomain" });
    expect(match("a.b.docs.gep.com")).toEqual({ allowed: true, reason: "allowed_subdomain" });
  });

  it("does not treat the wildcard's own base host as matching", () => {
    expect(match("docs.gep.com")).toMatchObject({ allowed: false, kind: "unapproved_subdomain" });
  });

  it("flags leaked staging / auth subdomains as unapproved_subdomain", () => {
    expect(match("smartstaging-auth.gep.com")).toEqual({ allowed: false, kind: "unapproved_subdomain", ownedRoot: "gep.com" });
    expect(match("uat.gep.com")).toMatchObject({ kind: "unapproved_subdomain" });
  });

  it("allows sister domains and flags their unapproved subdomains", () => {
    expect(match("smartbygep.com")).toEqual({ allowed: true, reason: "sister_domain" });
    expect(match("www.smartbygep.com")).toEqual({ allowed: true, reason: "sister_domain" });
    expect(match("qa.smartbygep.com")).toEqual({ allowed: false, kind: "unapproved_subdomain", ownedRoot: "smartbygep.com" });
  });

  it("allows approved third parties including their subdomains", () => {
    expect(match("linkedin.com")).toEqual({ allowed: true, reason: "approved_third_party" });
    expect(match("in.linkedin.com")).toEqual({ allowed: true, reason: "approved_third_party" });
    expect(match("en.wikipedia.org")).toEqual({ allowed: true, reason: "approved_third_party" });
  });

  it("flags everything else as external_spam", () => {
    expect(match("gep-reviews.xyz")).toEqual({ allowed: false, kind: "external_spam" });
    // Look-alikes must not pass suffix checks.
    expect(match("notgep.com")).toEqual({ allowed: false, kind: "external_spam" });
    expect(match("gep.com.evil.io")).toEqual({ allowed: false, kind: "external_spam" });
    expect(match("fakelinkedin.com")).toEqual({ allowed: false, kind: "external_spam" });
  });

  it("allows every owned subdomain when allowAllSubdomains is on", () => {
    const m = createMatcher({ ...base, allowAllSubdomains: true });
    expect(m("smartstaging-auth.gep.com")).toEqual({ allowed: true, reason: "allowed_subdomain" });
    expect(m("qa.smartbygep.com")).toEqual({ allowed: true, reason: "allowed_subdomain" });
    expect(m("spam.io")).toEqual({ allowed: false, kind: "external_spam" });
  });
});
