import { describe, expect, it } from "vitest";
import { clearFailures, hashPassword, lockedForMinutes, recordFailure, verifyPassword } from "@/core/monitors/password";

describe("monitor passwords", () => {
  it("verifies the right password and rejects others", async () => {
    const hash = await hashPassword("correct horse");
    expect(hash.startsWith("scrypt$")).toBe(true);
    expect(hash).not.toContain("correct horse");
    expect(await verifyPassword("correct horse", hash)).toBe(true);
    expect(await verifyPassword("correct hors", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("salts each hash", async () => {
    expect(await hashPassword("same")).not.toBe(await hashPassword("same"));
  });

  it("treats malformed stored hashes as a mismatch", async () => {
    expect(await verifyPassword("x", "garbage")).toBe(false);
  });

  it("locks a monitor after 5 failures for the rest of the 15-minute window", () => {
    const id = "lock-test";
    const t0 = 1_000_000;
    for (let i = 0; i < 4; i++) recordFailure(id, t0);
    expect(lockedForMinutes(id, t0)).toBe(0);
    recordFailure(id, t0);
    expect(lockedForMinutes(id, t0 + 60_000)).toBe(14);
    expect(lockedForMinutes(id, t0 + 15 * 60_000)).toBe(0);
    recordFailure(id, t0);
    clearFailures(id);
    expect(lockedForMinutes(id, t0)).toBe(0);
  });
});
