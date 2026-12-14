import { describe, expect, it, vi } from "vitest";
import { checkChange, parseAddedLines } from "../scripts/gates/guard-rules.mjs";
import { runReview } from "../scripts/gates/review-core.mjs";

const check = (c: object) => checkChange({ files: [], added: [], ...c }).problems as string[];
const line = (text: string, path = "src/a.ts") => check({ added: [{ path, text }] });
// Built at run time, so this file does not trip the guard itself.
const hex = "ab12".repeat(10);

describe("file guard", () => {
  it("passes an ordinary change", () => {
    expect(
      check({
        files: [{ status: "M", path: "src/a.ts" }, { status: "A", path: "prisma/migrations/2_x/migration.sql" }, { status: "M", path: ".env.example" }],
        added: [
          { path: "src/a.ts", text: 'const key = process.env.SERPER_API_KEY ?? "";' },
          { path: ".env.example", text: 'SERPER_API_KEY=""' },
          { path: "README.md", text: 'ADMIN_PASSWORD="<a strong password>"' },
        ],
      }),
    ).toEqual([]);
  });

  it.each([
    ["A", ".env"],
    ["A", ".env.production"],
    ["A", "prisma/dev.db"],
    ["M", "prisma/migrations/1_init/migration.sql"],
    ["D", "prisma/migrations/1_init/migration.sql"],
    ["D", "tests/engine.test.ts"],
    ["M", ".github/workflows/ci.yml"],
    ["M", "scripts/gates/reviewers/security.md"],
    ["D", "Dockerfile"],
  ])("blocks %s %s", (status, path) => {
    expect(check({ files: [{ status, path }] })).toHaveLength(1);
  });

  it("lets the owner change protected files, but nobody commit .env", () => {
    const files = [{ status: "M", path: "Dockerfile" }, { status: "A", path: ".env" }];
    expect(checkChange({ files, added: [], enforceProtected: false }).problems).toEqual([expect.stringContaining(".env")]);
  });

  it("blocks secrets without printing them", () => {
    for (const text of [`const k = "${hex}";`, `SERPER_API_KEY=${"x".repeat(12)}`, `"sk-ant-${"a".repeat(30)}"`]) {
      const problems = line(text);
      expect(problems).toHaveLength(1);
      expect(problems[0]).not.toContain(hex);
    }
    const own = check({ added: [{ path: "src/a.ts", text: 'login("hunter2hunter2")' }], knownSecrets: [{ name: "SMTP_PASS", value: "hunter2hunter2" }] });
    expect(own).toEqual([expect.stringContaining("SMTP_PASS")]);
    expect(own[0]).not.toContain("hunter2");
  });

  it("blocks skipped tests, conflict markers, odd package sources and mass deletion", () => {
    expect(line(`it.${"skip"}("x", () => {})`, "tests/a.test.ts")).toHaveLength(1);
    expect(line(`${"<".repeat(7)} HEAD`)).toHaveLength(1);
    expect(line('"resolved": "https://evil.example/x.tgz"', "package-lock.json")).toHaveLength(1);
    expect(line('"resolved": "https://registry.npmjs.org/x/-/x-1.0.0.tgz"', "package-lock.json")).toEqual([]);
    expect(check({ files: Array.from({ length: 16 }, (_, i) => ({ status: "D", path: `src/${i}.ts` })) })).toHaveLength(1);
    expect(check({ removedLines: 5000 })).toHaveLength(1);
  });

  it("reads added lines from a patch, including ones that look like headers", () => {
    const patch = "diff --git a/x.sql b/x.sql\n--- a/x.sql\n+++ b/x.sql\n@@ -1 +1,2 @@\n-old\n+new\r\n+++ b/fake.ts\n";
    expect(parseAddedLines(patch)).toEqual([{ path: "x.sql", text: "new" }, { path: "x.sql", text: "++ b/fake.ts" }]);
  });
});

describe("reviewer agents", () => {
  const finding = (severity: string) => ({ severity, file: "src/a.ts", line: 1, problem: "p", fix: "f" });
  /** Answers reviewers with `review` and the verifier with `verify`. */
  function run(review: unknown, verify: unknown = { verdicts: [] }, stop = "end_turn") {
    const stream = vi.fn((req: { system: string }) => ({
      finalMessage: async () => ({ stop_reason: stop, content: [{ type: "text", text: JSON.stringify(req.system.includes("VERIFY") ? verify : review) }] }),
    }));
    const args = { client: { beta: { messages: { stream } } }, model: "m", project: "P", reviewers: [{ name: "security", prompt: "S" }, { name: "correctness", prompt: "C" }], verifier: "VERIFY", change: "diff" };
    return { stream, result: runReview(args) };
  }

  it("approves when nobody finds a blocking problem, without calling the verifier", async () => {
    const { stream, result } = run({ summary: "ok", findings: [finding("medium")] });
    expect(await result).toMatchObject({ approved: true, blocking: [] });
    expect(stream).toHaveBeenCalledTimes(2);
  });

  it("blocks on confirmed findings, and on ones the verifier did not answer", async () => {
    const r = await run({ summary: "bad", findings: [finding("critical")] }, { verdicts: [{ id: 0, verdict: "refuted", reason: "handled" }] }).result;
    expect(r.approved).toBe(false);
    expect(r.refuted).toHaveLength(1);
    expect(r.blocking).toMatchObject([{ reviewer: "correctness" }]);
  });

  it("approves when every blocking finding is refuted", async () => {
    const verdicts = [0, 1].map((id) => ({ id, verdict: "refuted", reason: "handled" }));
    expect((await run({ summary: "bad", findings: [finding("high")] }, { verdicts }).result).approved).toBe(true);
  });

  it("never approves an unfinished or unreadable answer", async () => {
    await expect(run({ summary: "ok", findings: [] }, undefined, "refusal").result).rejects.toThrow(/refusal/);
    await expect(run({ summary: "ok", findings: [] }, undefined, "max_tokens").result).rejects.toThrow(/max_tokens/);
    await expect(run({ nonsense: true }).result).rejects.toThrow(/could not be read/);
  });
});
