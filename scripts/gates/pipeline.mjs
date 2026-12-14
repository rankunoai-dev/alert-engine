/**
 * The build pipeline: the same steps before a push and on GitHub.
 * Tools are started directly from node_modules, so editing package.json
 * scripts cannot turn a step into a no-op.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tmp = mkdtempSync(join(tmpdir(), "alert-engine-"));
const dbUrl = (name) => `file:${join(tmp, name).replaceAll("\\", "/")}`;
const env = { ...process.env, DATABASE_URL: dbUrl("build.db"), NEXT_DIST_DIR: ".next-check", NEXT_TELEMETRY_DISABLED: "1" };
const prisma = "node_modules/prisma/build/index.js";

const steps = [
  ["Database schema is valid", prisma, "validate"],
  [
    "Migrations match the schema",
    prisma, "migrate", "diff", "--exit-code",
    "--from-migrations", "prisma/migrations",
    "--to-schema-datamodel", "prisma/schema.prisma",
    "--shadow-database-url", dbUrl("shadow.db"),
  ],
  ["Types", "node_modules/typescript/bin/tsc", "--noEmit"],
  ["Lint", "node_modules/eslint/bin/eslint.js", "--max-warnings", "0"],
  ["Tests", "node_modules/vitest/vitest.mjs", "run"],
  ["Production build", "node_modules/next/dist/bin/next", "build"],
];

let failed = null;
for (const [name, ...args] of steps) {
  const started = Date.now();
  const r = spawnSync(process.execPath, args, { env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  if (r.status !== 0) {
    console.error(`  ✗ ${name} (${seconds}s)\n${r.stdout ?? ""}${r.stderr ?? ""}${r.error ?? ""}`);
    failed = name;
    break;
  }
  console.log(`  ✓ ${name} (${seconds}s)`);
}
rmSync(tmp, { recursive: true, force: true });
if (failed) {
  console.error(`Build pipeline failed at: ${failed}`);
  process.exit(1);
}
console.log("Build pipeline: passed");
