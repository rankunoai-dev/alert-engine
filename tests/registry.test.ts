import { describe, expect, it } from "vitest";
import { ZodObject } from "zod";
import { describeEngine, listEngines } from "@/engines/registry";

/**
 * Contract checks every registered engine must pass. A new engine added to
 * registry.ts is covered automatically.
 */
describe.each(listEngines().map((e) => [e.meta.slug, e] as const))("engine contract: %s", (_slug, engine) => {
  it("has a URL-safe slug and complete metadata", () => {
    expect(engine.meta.slug).toMatch(/^[a-z0-9-]+$/);
    expect(engine.meta.name).toBeTruthy();
    expect(engine.meta.findingNoun.plural).toBeTruthy();
  });

  it("declares a form field for every config key, and nothing else", () => {
    expect(engine.configSchema).toBeInstanceOf(ZodObject);
    const schemaKeys = Object.keys((engine.configSchema as unknown as ZodObject<never>).shape).sort();
    const fieldKeys = engine.configFields.map((f) => f.key).sort();
    expect(fieldKeys).toEqual(schemaKeys);
  });

  it("declares at least one finding type with a severity", () => {
    const types = Object.values(engine.findingTypes);
    expect(types.length).toBeGreaterThan(0);
    for (const t of types) expect(["info", "warning", "critical"]).toContain(t.severity);
  });

  it("is serialisable for the UI", () => {
    expect(() => JSON.stringify(describeEngine(engine))).not.toThrow();
  });
});
