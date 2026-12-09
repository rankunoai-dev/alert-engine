import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminPasswordStatus, verifyAdminPassword } from "@/core/admin";
import { resetSettingsCache } from "@/core/config/env";
import { clearFailures } from "@/core/monitors/password";

// The run gate reads the monitor from the database: answer with an unapproved one.
vi.mock("@/core/db", () => ({
  db: {
    monitor: {
      findUnique: vi.fn(async () => ({
        id: "m1",
        engineSlug: "serp-pollution",
        clientName: "GEP",
        label: null,
        cronExpr: "0 9 * * *",
        timezone: "UTC",
        recipientEmails: "[]",
        isEnabled: true,
        approvedAt: null,
        passwordHash: null,
        configJson: "{}",
        lastRunAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
    },
  },
}));

function setAdmin(value: string) {
  vi.stubEnv("ADMIN_PASSWORD", value);
  resetSettingsCache();
}

describe("admin password", () => {
  beforeEach(() => clearFailures("__admin__"));
  afterEach(() => {
    vi.unstubAllEnvs();
    resetSettingsCache();
  });

  it("refuses everything when no admin password is configured (fails closed)", () => {
    setAdmin("");
    expect(adminPasswordStatus().ok).toBe(false);
    expect(() => verifyAdminPassword("anything")).toThrow(/Admin approval is not set up/);
    setAdmin("short");
    expect(() => verifyAdminPassword("short")).toThrow(/at least 8 characters/);
  });

  it("accepts the right password and rejects wrong or missing ones", () => {
    setAdmin("correct-horse-battery");
    expect(() => verifyAdminPassword("correct-horse-battery")).not.toThrow();
    expect(() => verifyAdminPassword("wrong")).toThrow("Incorrect admin password");
    expect(() => verifyAdminPassword(undefined)).toThrow("Enter the admin password");
  });

  it("locks admin actions after 5 wrong passwords, even for the right one", () => {
    setAdmin("correct-horse-battery");
    for (let i = 0; i < 5; i++) expect(() => verifyAdminPassword("nope")).toThrow("Incorrect admin password");
    expect(() => verifyAdminPassword("correct-horse-battery")).toThrow(/Too many wrong admin passwords/);
  });
});

describe("approval gate", () => {
  it("an unapproved monitor cannot run, whatever triggers it", async () => {
    const { startMonitorRun } = await import("@/core/runner/run-monitor");
    await expect(startMonitorRun("m1", { trigger: "manual" })).rejects.toThrow(/waiting for admin approval/);
    await expect(startMonitorRun("m1", { trigger: "cron" })).rejects.toThrow(/waiting for admin approval/);
  });
});
