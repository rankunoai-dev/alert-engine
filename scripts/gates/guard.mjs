/**
 * File guard: blocks secrets, protected files, rewritten migrations, deleted
 * tests and mass deletions. Uses only Node and git.
 *   node scripts/gates/guard.mjs [--base origin/main] [--head HEAD]
 * On GitHub, PR_AUTHOR / PR_SENDER / REPO_OWNER say whether the owner made the change.
 */
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { changedFiles, git, parseRange } from "./git.mjs";
import { checkChange, parseAddedLines } from "./guard-rules.mjs";

const { base, head } = parseRange(process.argv);
const { PR_AUTHOR, PR_SENDER, REPO_OWNER, CI } = process.env;
// Locally we can't prove who is pushing, so protected files are only a note there. GitHub enforces it.
const byOwner = Boolean(REPO_OWNER) && PR_AUTHOR === REPO_OWNER && PR_SENDER === REPO_OWNER;

let knownSecrets = [];
if (!CI) {
  try {
    knownSecrets = Object.entries(parseEnv(readFileSync(".env", "utf8")))
      .filter(([name, value]) => /(KEY|PASS|PASSWORD|SECRET|TOKEN)$/.test(name) && value.length >= 8)
      .map(([name, value]) => ({ name, value }));
  } catch {
    // No .env here.
  }
}

const removedLines = git("diff", "--no-renames", "--numstat", base, head, "--", ".", ":(exclude)package-lock.json")
  .split("\n")
  .reduce((sum, line) => sum + (Number(line.split("\t")[1]) || 0), 0);

const { problems, notes } = checkChange({
  files: changedFiles(base, head),
  // -m also shows what a merge commit itself changed.
  added: parseAddedLines(git("-c", "core.quotePath=false", "log", "-p", "-m", "--no-color", "--no-ext-diff", "--no-renames", "--format=", "-U0", `${base}..${head}`)),
  removedLines,
  knownSecrets,
  enforceProtected: Boolean(CI) && !byOwner,
});

for (const n of notes) console.log(`  note: ${n}`);
if (problems.length) {
  console.error(`File guard: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  process.exit(1);
}
console.log("File guard: passed");
