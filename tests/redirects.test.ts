import { describe, expect, it, vi } from "vitest";
import { createRedirectResolver, decodeGoogleRedirect, isGoogleRedirect } from "@/engines/serp-pollution/redirects";

const GOTO = "https://www.google.com/goto?url=CAESZQHEIkXX&gsessionid=abc";

describe("Google redirect links", () => {
  it("recognises only Google /url and /goto links", () => {
    expect(isGoogleRedirect(GOTO)).toBe(true);
    expect(isGoogleRedirect("https://www.google.com/url?q=https://x.com/")).toBe(true);
    expect(isGoogleRedirect("https://google.co.in/url?q=https://x.com/")).toBe(true);
    expect(isGoogleRedirect("https://www.google.com/search?q=gep")).toBe(false);
    expect(isGoogleRedirect("https://notgoogle.com/url?q=https://x.com/")).toBe(false);
  });

  it("reads a readable /url?q= target without a request", async () => {
    expect(decodeGoogleRedirect("https://www.google.com/url?q=https://uat.gep.com/a&sa=U")).toBe("https://uat.gep.com/a");
    const fetchImpl = vi.fn();
    const r = createRedirectResolver({ signal: new AbortController().signal, fetchImpl });
    expect(await r.resolve("https://www.google.com/url?q=https://uat.gep.com/a")).toBe("https://uat.gep.com/a");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("asks Google for an opaque /goto target once, without following it", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(null, { status: 302, headers: { Location: "https://businessnetworkdev.gep.com/register" } }));
    const r = createRedirectResolver({ signal: new AbortController().signal, fetchImpl });
    expect(await r.resolve(GOTO)).toBe("https://businessnetworkdev.gep.com/register");
    expect(await r.resolve(GOTO)).toBe("https://businessnetworkdev.gep.com/register");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: "manual" });
  });

  it("returns null when the target cannot be recovered", async () => {
    const noLocation = createRedirectResolver({ signal: new AbortController().signal, fetchImpl: vi.fn(async () => new Response("", { status: 200 })) });
    expect(await noLocation.resolve(GOTO)).toBeNull();
    const failing = createRedirectResolver({ signal: new AbortController().signal, fetchImpl: vi.fn(async () => Promise.reject(new Error("net"))) });
    expect(await failing.resolve(GOTO)).toBeNull();
  });
});
