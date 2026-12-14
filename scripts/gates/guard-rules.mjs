/**
 * Fixed rules for the file guard. Pure functions: no git, no files, no network.
 * Unlike the AI reviewers these cannot be talked round, so anything that must
 * never happen belongs here.
 */

/** Only the repository owner may change these: they are the gates themselves, or how the app is deployed. */
const PROTECTED = [/^\.github\//, /^\.githooks\//, /^scripts\//, /^Dockerfile$/, /^\.dockerignore$/, /^\.gitattributes$/, /^\.gitignore$/];

const FORBIDDEN = [
  [/(^|\/)\.env(?!\.example$)(\.|$)/, "environment file (holds real passwords)"],
  [/\.(db|db-journal|sqlite|sqlite3)$/i, "database file"],
  [/\.(pem|key|p12|pfx)$/i, "private key file"],
  [/(^|\/)(node_modules|\.next|\.next-check|coverage)\//, "generated folder"],
];

const SECRETS = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/, "Anthropic API key"],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/, "AWS access key"],
  [/\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/, "GitHub token"],
  [/\bAIza[A-Za-z0-9_-]{30,}/, "Google API key"],
  [/\bre_[A-Za-z0-9_]{20,}/, "Resend API key"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/["'=:\s][0-9a-f]{40}(?:[0-9a-f]{24})?["'\s]/i, "40/64-character key (the shape of a Serper or SerpApi key)"],
  // KEY="value" as in an .env file. Empty values and <placeholders> are fine.
  [/^\s*(?:export\s+)?[A-Z][A-Z0-9_]*(?:KEY|PASS|PASSWORD|SECRET|TOKEN)\s*=\s*["']?(?![<$"'\s]|process\.)\S{6,}/, "password or key with a real value"],
];

const MAX_DELETED_FILES = 15;
const MAX_REMOVED_LINES = 1500;

export const isProtected = (path) => PROTECTED.some((re) => re.test(path));

/**
 * files: [{ status, path }]
 * added: [{ path, text }]   every line added by any commit in the range, so a
 *                           secret that was added and later removed still counts
 * removedLines: number      lines removed, lockfile excluded
 * knownSecrets: [{ name, value }]   values from the local .env, if there is one
 */
export function checkChange({ files, added, removedLines = 0, knownSecrets = [], enforceProtected = true }) {
  const problems = [];
  const notes = [];

  for (const { status, path } of files) {
    const forbidden = status !== "D" && FORBIDDEN.find(([re]) => re.test(path));
    if (forbidden) problems.push(`${path}: must not be committed: ${forbidden[1]}.`);
    if (isProtected(path)) {
      const message = `${path}: protected file; only the repository owner may change it.`;
      (enforceProtected ? problems : notes).push(message);
    }
    if (/^prisma\/migrations\/.+\.sql$/.test(path) && status !== "A") {
      problems.push(`${path}: an existing migration was changed or deleted. It may already have run in production; add a new migration instead.`);
    }
    if (/^tests\//.test(path) && status === "D") problems.push(`${path}: a test file was deleted. Ask the owner if it is really obsolete.`);
  }

  const deleted = files.filter((f) => f.status === "D").length;
  if (deleted > MAX_DELETED_FILES) problems.push(`${deleted} files deleted in one change (limit ${MAX_DELETED_FILES}).`);
  if (removedLines > MAX_REMOVED_LINES) problems.push(`${removedLines} lines removed in one change (limit ${MAX_REMOVED_LINES}).`);

  const seen = new Set();
  const report = (message) => {
    if (!seen.has(message)) problems.push(message);
    seen.add(message);
  };
  for (const { path, text } of added) {
    // Never print the secret itself: CI logs may be widely readable.
    for (const { name, value } of knownSecrets) if (text.includes(value)) report(`${path}: contains the real value of ${name} from your .env.`);
    if (path === "package-lock.json") {
      const url = text.match(/"resolved":\s*"([^"]+)"/)?.[1];
      if (url && !url.startsWith("https://registry.npmjs.org/")) report(`package-lock.json: a package is downloaded from outside npm: ${url}`);
      continue;
    }
    for (const [re, what] of SECRETS) if (re.test(text)) report(`${path}: looks like it contains a secret: ${what}. Remove it from the branch history too.`);
    if (/^(<{7}|>{7})( |$)/.test(text)) report(`${path}: unresolved merge conflict marker.`);
    if (/@ts-nocheck/.test(text) && /\.(ts|tsx|mts)$/.test(path)) report(`${path}: @ts-nocheck switches off type checking for the whole file.`);
    if (/^tests\//.test(path) && /\b(it|test|describe)\.(skip|only|todo)\b/.test(text)) report(`${path}: skipped or .only test; every test must run.`);
  }
  return { problems, notes };
}

/** Parses `git log -p --format= -U0` output into added lines. */
export function parseAddedLines(patch) {
  const added = [];
  let path = null;
  let inHunk = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) inHunk = false;
    else if (line.startsWith("@@")) inHunk = true;
    else if (!inHunk && line.startsWith("+++ ")) path = line.slice(4).replace(/^"?b\//, "").replace(/"?\t?$/, "");
    else if (inHunk && line.startsWith("+") && path) added.push({ path, text: line.slice(1).replace(/\r$/, "") });
  }
  return added;
}
