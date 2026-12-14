/**
 * Reviewer agents over the commits between main and the branch.
 *   node scripts/gates/review.mjs [--base origin/main] [--head HEAD]
 * Needs ANTHROPIC_API_KEY (from the environment or .env). Never runs or checks
 * out the change: it only reads it through git.
 */
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import Anthropic from "@anthropic-ai/sdk";
import { changedFiles, git, parseRange } from "./git.mjs";
import { formatReport, runReview } from "./review-core.mjs";

const MAX_DIFF_CHARS = 400_000;
const MAX_CONTEXT_CHARS = 400_000;

function fail(message) {
  console.error(`Reviewer agents: ${message}`);
  process.exit(1);
}

const { CI } = process.env;
if (!CI) {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env here.
  }
}

const { base, head } = parseRange(process.argv);
const files = changedFiles(base, head);
if (!files.length) {
  console.log("Reviewer agents: nothing to review");
  process.exit(0);
}

const diff = git("diff", "--no-renames", "--no-color", "--no-ext-diff", "-U10", base, head, "--", ".", ":(exclude)package-lock.json");
if (diff.length > MAX_DIFF_CHARS) fail("this change is too large to review properly. Split it into smaller branches.");

// Whole files give the reviewers the code around each change.
let budget = MAX_CONTEXT_CHARS;
const context = [];
const omitted = [];
for (const { status, path } of files) {
  if (status === "D" || path === "package-lock.json") continue;
  const text = git("show", `${head}:${path}`);
  if (text.includes("\0")) omitted.push(`${path} (binary)`);
  else if (text.length > budget) omitted.push(`${path} (large; see the diff)`);
  else {
    budget -= text.length;
    context.push(`## ${path}\n${text}`);
  }
}
const change = [
  "# Changed files",
  files.map((f) => `${f.status} ${f.path}`).join("\n"),
  "# Diff",
  diff,
  "# Full content of the changed files, after the change",
  ...context,
  ...(omitted.length ? [`Not shown in full: ${omitted.join(", ")}`] : []),
].join("\n\n");

const dir = join(dirname(fileURLToPath(import.meta.url)), "reviewers");
const read = (name) => readFileSync(join(dir, name), "utf8");
const project = read("_project.md");
const verifier = read("_verifier.md");
const reviewers = readdirSync(dir)
  .filter((f) => f.endsWith(".md") && !f.startsWith("_"))
  .sort()
  .map((f) => ({ name: f.slice(0, -3), prompt: read(f) }));
const model = process.env.REVIEW_MODEL || "claude-opus-5-5";

// Locally, don't pay twice for a change that was already approved. GitHub always reviews.
const passFile = git("rev-parse", "--git-path", "reviewer-pass").trim();
const key = createHash("sha256").update(JSON.stringify([model, project, verifier, reviewers, change])).digest("hex");
if (!CI) {
  try {
    if (readFileSync(passFile, "utf8").trim() === key) {
      console.log("Reviewer agents: already approved this exact change");
      process.exit(0);
    }
  } catch {
    // Not approved yet.
  }
}

if (!process.env.ANTHROPIC_API_KEY) {
  fail(CI ? "the ANTHROPIC_API_KEY secret is missing from the ai-review environment." : "set ANTHROPIC_API_KEY in your .env (ask the owner for your own key).");
}

console.log(`Reviewer agents: ${reviewers.map((r) => r.name).join(", ")} are reading ${files.length} file(s); this takes a few minutes…`);
let result;
try {
  const client = new Anthropic({ maxRetries: 3, timeout: 15 * 60_000 });
  result = await runReview({ client, model, project, reviewers, verifier, change });
} catch (err) {
  fail(`the review could not be completed, so the change is not approved. ${err instanceof Error ? err.message : err}`);
}

const report = formatReport(result);
// "::" at the start of a line is a command to GitHub Actions; the report quotes untrusted code.
console.log(report.replaceAll("::", ": :"));
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
if (!result.approved) process.exit(1);
if (!CI) writeFileSync(passFile, key);
