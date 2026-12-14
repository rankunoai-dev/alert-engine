# RankUno Multi-Alert Engine

Scheduled, per-client alerts with a mandatory email on every run. Engine #1, **SERP Brand Pollution**, scans Google results (pages 1–N, live via Serper.dev) for brand queries and flags:

- **Polluting Domain** (stored as `external_spam`): external domains not on the client's approved list that rank for the brand
- **Unapproved Subdomain**: subdomains of the client's own domains that leaked into Google (staging, UAT, auth hosts)

The codebase is a platform for **many alert types**. Each alert type is a self-contained *engine*. The runner, scheduler, database, UI and emails work with any engine, so adding a new alert type means adding one folder and one line in the registry. See [docs/ADDING_AN_ENGINE.md](docs/ADDING_AN_ENGINE.md).

## Quick start

```bash
npm install                 # also runs `prisma generate`
cp .env.example .env        # then fill in SERPER_API_KEY and SMTP_*
npx prisma migrate deploy   # creates prisma/dev.db
npm run db:seed             # optional: a paused sample GEP monitor
npm run dev                 # http://localhost:3000
```

Check configuration at `GET /api/health`. It tests the database and the SMTP login, and reports each engine's readiness. It makes no paid API calls.

Requires Node.js ≥ 20.17. Node 20 is end-of-life, so Node 22 LTS is recommended. Tailwind is pinned to 4.3.3 and vitest to 3.2.7 because later versions need Node ≥ 22.12. Unpin them after upgrading Node.

## Admin approval

`ADMIN_PASSWORD` (environment variable, 8+ characters) guards everything that spends search credits or emails clients:

- **New monitors start as "awaiting approval".** They are never scheduled and cannot be run until an admin clicks **Approve** (dashboard or monitor page) and enters the admin password.
- **Run now** always asks for the admin password.
- If `ADMIN_PASSWORD` is not set, nothing can be approved or run by hand, and the dashboard and `/api/health` say so. Five wrong admin passwords in 15 minutes lock admin actions for the rest of the window.

The admin password is separate from each monitor's own password, which protects editing, pausing, deleting and triage of that monitor. Monitors that existed before approval was introduced were approved automatically by the migration.

## How a run works

1. The **scheduler** (node-cron, started from `src/instrumentation.ts`) fires each enabled monitor on its own cron expression in its own timezone. "Run now" in the UI starts a manual run.
2. The **runner** locks the monitor (no overlapping runs), creates an `EngineRun` row and calls `engine.execute()` with a timeout.
3. The monitor's **triage decisions** are applied: approved and ignored findings are dropped (counted as `suppressedCount`), and confirmed threats become Critical.
4. Findings are compared with the monitor's previous completed run to mark each one **New** or **Recurring**, then saved.
5. An email is **always** sent to the monitor's recipients:

| Outcome | Subject |
|---|---|
| 1+ alarming findings (Critical / High / Medium) | `[ALERT] GEP — 3 Polluting / Unapproved URLs Found (1 Critical)` |
| Nothing alarming, full scan | `[ALL CLEAR] GEP — 0 Polluting Domains Found` |
| Nothing alarming, part of the scan failed | `[INCOMPLETE] …` (never reported as all-clear) |
| The run failed | `[RUN FAILED] …` |

**Severity.** Every finding is `critical`, `high`, `warning` (shown as *Medium*) or `info` (shown as *Low*). Only the first three are alarming. Low findings never trigger an ALERT; they are listed compactly under "Not alarming" in the email and folded away on the dashboard.

**Triage.** On the monitor page each result has **Approve site** (the whole site is fine, e.g. gartner.com), **Ignore** (this URL only, e.g. an unrelated "GEP") and **Confirm threat** (always Critical from now on). Decisions need the monitor password, are listed under *Your decisions* with Undo, and apply from the next run. After one correct password, the browser keeps it for that tab only (sessionStorage) so triage needs no retyping.

Email delivery problems are recorded on the run (`emailSent`, `emailError`) and shown in the dashboard. A manual run can untick **Send email** for testing. Scheduled runs always send.

## SERP Brand Pollution: detection rules

For every organic result, the hostname is lowercased and checked in this order:

1. Matches an **allowed subdomain** entry (exact `blog.gep.com`, or wildcard `*.docs.gep.com` = anything *under* docs.gep.com) → allowed
2. Is the **primary** or a **sister** domain, bare or `www.` → allowed
3. Is any other subdomain of a primary/sister domain → **Unapproved Subdomain**, unless *Allow every subdomain* is on
4. Is an **approved third-party** domain or one of its subdomains (`linkedin.com` covers `in.linkedin.com`) → allowed
5. Anything else → **Polluting Domain**

Suffix checks are dot-anchored, so `notgep.com` and `gep.com.evil.io` are never treated as gep.com. Each URL is reported once per run even if it ranks for several queries; the finding lists all of them.

### Searches each run makes (`queries.ts`)

In this order (if the per-run cap is hit, later searches are skipped):

1. **Leaked subdomains, new hosts**: `site:gep.com -site:www.gep.com -site:events.gep.com -site:europe.gep.com …`. Every allowed subdomain is excluded (up to 24) so known sites don't fill the result slots. One per primary/sister domain.
2. **Leaked subdomains, risky names**: `site:gep.com -site:www.gep.com (inurl:dev OR inurl:uat OR …)`, 8 words per search.
3. **Your brand searches**: the custom queries, if any.
4. **Junk & scam searches**: each brand name × each template, e.g. `GEP login`, `GEP customer care number`, `GEP careers job offer`, `GEP scam`, `GEP apk download`.

Searches 1, 2 and 4 use *Pages per extra search*; 3 uses *Pages per search*. At most 60 searches per run. The monitor page lists the exact searches under *Searches this monitor runs*.

### How findings are rated (`risk.ts`, `ai-triage.ts`)

**Unapproved subdomains**, by name: login / identity (`auth`, `idp`, `sts`, `sso`, `login`…) or non-production (`dev`, `uat`, `staging`, `test`, `qa`…) → **Critical**; `www2`/`www3` mirrors and internal services (`api`, `admin`, `internal`, `wopi`, `partner`…) or your own risky words → **High**; anything else → **Medium**.

**Polluting domains** get a 0–100 score from free rule checks on the title, snippet, URL and domain: adult / gambling words (80), pharma spam (70), phone number + customer-care wording (60), look-alike domain (60), job offer asking for a fee (50), APK / crack (50), brand name in a domain the client doesn't own (30, +30 with a login page), scam / complaint wording (30), comparison page (25), login wording (25), spam TLD (20). Well-known reputable sites (Gartner, LinkedIn, G2, news sites…) are capped at 15 unless a strong rule fires. Score ≥ 70 → Critical, ≥ 45 → High, ≥ 25 → Medium, otherwise Low.

**Optional AI review**: with *AI review* ticked and `ANTHROPIC_API_KEY` set, Claude (`AI_TRIAGE_MODEL`, default `claude-opus-5-5`) reads each external result with the client description and returns a category, risk and one-line reason. Up to `AI_TRIAGE_MAX_RESULTS` (default 150) per run, riskiest first, in batches of 40. If it says *legitimate* or *unrelated*, that wins over weak rule hits (score < 70), not over strong ones. If the AI call fails, the run continues on rules alone and the run summary says so.

**Cost:** each results page is one Serper request, so a run costs at most the sum of every search's pages. The monitor page shows this number. Paging stops early when Google runs out of results. `SERPER_MAX_CALLS_PER_RUN` (default 60) caps any single run. Retries count against the cap.

## Working on this project

Nobody pushes to `main`. See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and the checks every change must pass. The gates live in `scripts/gates/`; each reviewer agent is a plain text file in `scripts/gates/reviewers/`, and adding a file there adds a reviewer.

## Project layout

```
src/
├── core/                     Platform: knows nothing about any specific engine
│   ├── config/env.ts         Typed, validated settings (only place env is read)
│   ├── errors.ts             AlertError hierarchy → HTTP status mapping
│   ├── logger.ts             JSON logs carrying traceId / runId / monitorId
│   ├── db.ts                 Prisma client singleton
│   ├── http.ts               API error responses
│   ├── monitors/             Monitor CRUD, validation, DTOs
│   ├── runner/               Run pipeline, New/Recurring diff, run locks
│   ├── runs.ts               Run & finding read models
│   ├── triage.ts             Approve / Ignore / Confirm threat decisions
│   └── scheduler.ts          Timezone-aware node-cron manager
├── engines/
│   ├── types.ts              The AlertEngine contract
│   ├── registry.ts           The list of engines; add new ones here
│   └── serp-pollution/       Engine #1
│       ├── index.ts          Engine definition + execute()
│       ├── config.ts         zod schema + form field declarations
│       ├── serper.ts         Serper.dev client (paging, retries, cost cap)
│       ├── queries.ts        Builds each run's searches (subdomain, brand, junk)
│       ├── risk.ts           Subdomain severity + external-site rule scoring
│       ├── ai-triage.ts      Optional Claude review of external results
│       ├── redirects.ts      Recovers real URLs behind Google redirect links
│       ├── matcher.ts        Allowlist / classification rules
│       ├── hostname.ts       Hostname & URL normalisation
│       └── email-template.ts Brand-specific subjects & columns
├── notifications/
│   ├── mailer.ts             SMTP via nodemailer (never throws)
│   └── email/                Shared email layout + generic template
├── components/               UI; the monitor form is generated from engine config
├── app/                      Pages and /api routes
├── instrumentation.ts        Starts the scheduler on server boot
└── middleware.ts             Optional HTTP Basic Auth
```

## API

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/engines` | Registered engines, their form fields and readiness |
| GET / POST | `/api/monitors` | List / create monitors |
| GET / PATCH / DELETE | `/api/monitors/:id` | Read / update / delete a monitor. PATCH needs `currentPassword` (optional `newPassword`); DELETE needs body `{ "password": "…" }` |
| POST | `/api/monitors/:id/approve` | Approve a new monitor. Body: `{ "adminPassword": "…" }` |
| POST | `/api/monitors/:id/run` | Start a manual run → `202 { runId }`. Body: `{ "adminPassword": "…", "sendEmail": false }` (`sendEmail: false` for a test run) |
| GET / POST | `/api/monitors/:id/decisions` | List / set a triage decision. POST body: `{ scope: "group"\|"finding", key, label?, decision: "approved"\|"ignored"\|"threat", password }` |
| DELETE | `/api/monitors/:id/decisions/:decisionId` | Undo a decision. Body: `{ "password": "…" }` |
| GET | `/api/runs/:id` | Run status, stats and findings (poll after a manual run) |
| GET | `/api/health` | Database, SMTP, scheduler and engine readiness |

POST `/api/monitors` needs a `password` (8+ characters). Each monitor has its own password, stored as a salted scrypt hash and never returned by the API. A wrong password returns `403`. After 5 wrong passwords in 15 minutes, that monitor refuses all attempts with `429` until the window ends. Monitors created before passwords existed must set one on their first edit.

Validation errors return `400` with `error.details.fieldErrors`, keyed like `clientName` or `config.primaryDomain`.

## Operations

- **Run the scheduler in exactly one process.** Set `SCHEDULER_ENABLED=false` on every other instance, or each instance sends its own duplicate emails.
- **Protect the app** before exposing it: set `BASIC_AUTH_USER` / `BASIC_AUTH_PASS`. The API can spend Serper credits and send email.
- On startup the scheduler marks any run left `running` by a crash as `failed`.
- **PostgreSQL:** change `provider` in `prisma/schema.prisma`, point `DATABASE_URL` at Postgres, and create a fresh migration. JSON is stored as text, so no model changes are needed.

## Scripts

| Script | Does |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm test` | Vitest unit tests (`tests/`) |
| `npm run typecheck` / `lint` | `tsc --noEmit` / ESLint (`no-console` enforced; use the logger) |
| `npm run db:migrate` | Create a migration after a schema change (dev) |
| `npm run db:deploy` | Apply migrations (prod) |
| `npm run db:seed` | Paused sample GEP monitor |
