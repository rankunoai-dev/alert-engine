# Adding a new alert engine

An engine is one alert type, such as "SERP brand pollution", "Core Web Vitals regression" or "robots.txt changed". The platform handles scheduling, locking, timeouts, storage, New/Recurring diffing, the dashboard and the mandatory email. An engine only does its own job: given a validated config, return a list of findings.

You will touch exactly two places:

1. a new folder, `src/engines/<your-slug>/`
2. one line in `src/engines/registry.ts`

No database migration, API route, scheduler or UI change is needed.

## 1. Define the config

`src/engines/robots-watch/config.ts`:

```ts
import { z } from "zod";
import type { ConfigField } from "@/engines/types";

export const configSchema = z.object({
  siteUrl: z.string().url("Enter a full URL, e.g. https://www.gep.com"),
  mustNotDisallow: z.array(z.string()).default(["/"]),
});
export type RobotsWatchConfig = z.infer<typeof configSchema>;

export const defaultConfig = { siteUrl: "", mustNotDisallow: ["/"] };

// One entry per schema key. A unit test enforces this.
export const configFields: ConfigField[] = [
  { key: "siteUrl", type: "text", label: "Site URL", required: true, placeholder: "https://www.gep.com" },
  { key: "mustNotDisallow", type: "list", label: "Paths that must stay crawlable", help: "One per line." },
];
```

Field types: `text`, `list` (one value per line → `string[]`), `number`, `boolean`, `select`. The form groups fields by the optional `section`.

## 2. Implement the engine

`src/engines/robots-watch/index.ts`:

```ts
import { IntegrationError } from "@/core/errors";
import type { AlertEngine } from "@/engines/types";
import { configFields, configSchema, defaultConfig, type RobotsWatchConfig } from "./config";

export const robotsWatchEngine: AlertEngine<RobotsWatchConfig> = {
  meta: {
    slug: "robots-watch",               // URL-safe, never change once in use
    name: "robots.txt Watch",
    description: "Alerts when robots.txt blocks paths that must stay crawlable.",
    version: "1.0.0",
    findingNoun: { singular: "Blocked Path", plural: "Blocked Paths" },
  },
  configSchema,
  defaultConfig,
  configFields,
  findingTypes: {
    blocked_path: { label: "Blocked Path", description: "A required path is disallowed.", severity: "critical" },
  },
  findingColumns: [{ key: "rule", label: "Rule" }],   // read from finding.data
  checkReadiness: () => [],                              // e.g. API keys this engine needs
  estimateApiCalls: () => 1,

  async execute({ config, signal, logger }) {
    const res = await fetch(new URL("/robots.txt", config.siteUrl), { signal });
    if (!res.ok) throw new IntegrationError(`robots.txt returned HTTP ${res.status}`);
    const body = await res.text();
    const findings = config.mustNotDisallow
      .filter((path) => body.includes(`Disallow: ${path}\n`))
      .map((path) => ({
        fingerprint: `blocked_path:${config.siteUrl}${path}`,   // stable across runs
        type: "blocked_path",
        title: `${path} is disallowed`,
        url: new URL("/robots.txt", config.siteUrl).toString(),
        data: { rule: `Disallow: ${path}` },
      }));
    logger.info("robots.txt checked", { findings: findings.length });
    return { findings, apiCalls: 0, itemsChecked: config.mustNotDisallow.length, stats: {}, warnings: [] };
  },
};
```

## 3. Register it

```ts
// src/engines/registry.ts
const ENGINES: AlertEngine<any>[] = [serpPollutionEngine, robotsWatchEngine];
```

It now appears on the dashboard, in the "New monitor" form, in `/api/engines` and in `/api/health`. `tests/registry.test.ts` runs the contract checks against it automatically.

## Rules every engine must follow

| Rule | Why |
|---|---|
| **Fingerprints must be stable** for the same underlying issue (e.g. `type:normalizedUrl`) and must not include timestamps or ranks. | New vs Recurring compares fingerprints with the previous run. |
| **Throw** when the run produced no usable result. **Push to `warnings`** when only part of it failed. | A throw gives a `[RUN FAILED]` email. Warnings give a `partial` run and `[INCOMPLETE]` instead of a false `[ALL CLEAR]`. |
| Pass `ctx.signal` to every network call. | The runner aborts long runs at `RUN_TIMEOUT_MS`. |
| Validate every external response with zod before use. | Upstream APIs change shape without warning. |
| Read settings via `getSettings()` (add new keys to `src/core/config/env.ts` and `.env.example`), never `process.env`. | One typed, validated place for configuration and secrets. |
| Log with `ctx.logger`, never `console`. | Log lines then carry traceId / runId / monitorId. ESLint enforces this. |
| Paid APIs: report `apiCalls`, implement `estimateApiCalls`, and add a hard per-run cap like `SERPER_MAX_CALLS_PER_RUN`. | Cost visibility and a ceiling on runaway spend. |
| Put engine-specific detail in `finding.data` and `stats`, not new DB columns. | Keeps the schema engine-agnostic. |

## Optional hooks

- `summarizeStats(stats)` turns your `stats` into readable lines for the run page and email. Without it, only primitive stat values are shown.
- `renderEmail(report)` gives a custom email. Usually you only need different subjects or columns: call `renderGenericEmail(report, { subjects, intros, columns })` as `serp-pollution/email-template.ts` does.

## Tests to add

Add unit tests in `tests/` for your detection logic and for the upstream client with a mocked `fetch` (see `tests/serper.test.ts` and `tests/engine.test.ts`). Never make real paid API calls in tests.
