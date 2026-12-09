import { describe, expect, it } from "vitest";
import { ValidationError } from "@/core/errors";
import { createMonitor } from "@/core/monitors/service";

describe("monitor validation", () => {
  it("reports common-field and engine-setting errors together", async () => {
    const err = await createMonitor({
      engineSlug: "serp-pollution",
      clientName: "",
      cronExpr: "* * * * * *",
      timezone: "Mars/Base",
      recipientEmails: ["nope"],
      config: { queries: [], primaryDomain: "???" },
    }).catch((e) => e);

    expect(err).toBeInstanceOf(ValidationError);
    expect(err.name).toBe("ValidationError");
    expect(Object.keys(err.details.fieldErrors).sort()).toEqual([
      "clientName",
      "config.primaryDomain",
      "cronExpr",
      "password",
      "recipientEmails",
      "timezone",
    ]);
  });

  it("rejects a short password", async () => {
    const err = await createMonitor({
      engineSlug: "serp-pollution",
      clientName: "GEP",
      cronExpr: "0 9 * * 1-5",
      timezone: "UTC",
      recipientEmails: ["a@b.com"],
      password: "short",
      config: { brandTerms: ["GEP"], primaryDomain: "gep.com" },
    }).catch((e) => e);
    expect(err.details.fieldErrors).toEqual({ password: "Use at least 8 characters" });
  });

  it("rejects unknown engines", async () => {
    const err = await createMonitor({ engineSlug: "nope" }).catch((e) => e);
    expect(err.details.fieldErrors).toEqual({ engineSlug: "Unknown alert engine" });
  });
});
