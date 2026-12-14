/**
 * Runs before every `git push` (see .githooks/pre-push). Git sends one line per
 * pushed ref on stdin: <local ref> <local sha> <remote ref> <remote sha>.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { git } from "./git.mjs";

function refuse(message) {
  console.error(`\nPush stopped: ${message}\n`);
  process.exit(1);
}

const refs = readFileSync(0, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => {
    const [, localSha, remoteRef] = line.split(" ");
    return { localSha, remoteRef };
  });

if (refs.some((r) => r.remoteRef === "refs/heads/main")) {
  refuse("nobody pushes to main. Push your own branch and open a pull request:\n  git switch -c your-name/what-you-changed\n  git push -u origin HEAD");
}

const pushed = refs.filter((r) => !/^0+$/.test(r.localSha)); // all zeros = deleting a remote branch
if (!pushed.length) process.exit(0);

const head = git("rev-parse", "HEAD").trim();
if (pushed.some((r) => git("rev-parse", `${r.localSha}^{commit}`).trim() !== head)) refuse("switch to the branch you are pushing first; the checks run on the files you have open.");
if (git("status", "--porcelain").trim()) refuse("you have uncommitted changes. Commit or stash them, so that what is checked is what is pushed.");

try {
  git("fetch", "--quiet", "origin", "main");
} catch {
  refuse("could not fetch the latest main from GitHub.");
}

// Cheapest first; the reviewers only see a change that already builds.
for (const [title, script] of [
  ["1/3 File guard", "guard.mjs"],
  ["2/3 Build pipeline", "pipeline.mjs"],
  ["3/3 Reviewer agents", "review.mjs"],
]) {
  console.log(`\n── ${title} ──`);
  const r = spawnSync(process.execPath, [`scripts/gates/${script}`], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) refuse(`"${title}" did not pass. Fix the problems above, commit, and push again.`);
}
console.log("\nAll checks passed. Pushing…\n");
