import { describe, expect, it } from "vitest";
import { annotateFindings } from "@/core/runner/diff";

const types = { a: { label: "A", description: "", severity: "critical" as const } };

describe("annotateFindings", () => {
  it("marks findings seen in the previous run as recurring and attaches severity", () => {
    const out = annotateFindings(
      [
        { fingerprint: "a:1", type: "a", title: "one", data: {} },
        { fingerprint: "a:2", type: "a", title: "two", data: {} },
        { fingerprint: "a:2", type: "a", title: "dup", data: {} },
        { fingerprint: "x:3", type: "unknown", title: "three", data: {} },
      ],
      new Set(["a:1"]),
      types,
    );
    expect(out.map((f) => [f.fingerprint, f.isNew, f.severity])).toEqual([
      ["a:1", false, "critical"],
      ["a:2", true, "critical"],
      ["x:3", true, "warning"],
    ]);
  });
});
