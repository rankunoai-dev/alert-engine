import { execFileSync } from "node:child_process";

export function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
}

/** "--base origin/main --head HEAD" → resolved commits, with base = where the branch left main. */
export function parseRange(argv) {
  const arg = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
  };
  const head = git("rev-parse", "--verify", `${arg("--head", "HEAD")}^{commit}`).trim();
  const base = git("merge-base", arg("--base", "origin/main"), head).trim();
  return { base, head };
}

/** [{ status: "A" | "M" | "D" | "T", path }]. Renames appear as a delete plus an add. */
export function changedFiles(base, head) {
  const parts = git("diff", "--no-renames", "--name-status", "-z", base, head).split("\0").filter(Boolean);
  const files = [];
  for (let i = 0; i < parts.length; i += 2) files.push({ status: parts[i][0], path: parts[i + 1] });
  return files;
}
