# Contributing

Nobody pushes to `main`: it deploys to production. Every change goes through your own branch and a pull request that the owner approves.

**This repository is public.** Everything you push, including branch names, commit messages and pull request comments, can be read by anyone. Never write a client's real internal server names, findings or contacts; invent names in tests and examples.

## Set up once

1. Clone the repo and run `npm install`. This also turns on the push checks.
2. Copy `.env.example` to `.env`. Ask the owner for your own `ANTHROPIC_API_KEY`: the reviewer agents need it before every push. Never use production passwords on your machine.
3. Run `npm run db:migrate`, then `npm run dev`.

## Every change

```
git switch main
git pull
git switch -c your-name/what-you-changed
# …edit, then commit…
git push -u origin HEAD
```

Then open a pull request on GitHub. Keep it to one topic: small changes are reviewed faster and better.

## What runs before a push

| Step | What it checks |
|---|---|
| 1. File guard | No passwords, `.env` or database files; no edits to old migrations; no deleted or skipped tests; no mass deletions |
| 2. Build pipeline | Database schema, migrations, types, lint, tests, production build |
| 3. Reviewer agents | Security, correctness, architecture and test integrity, read by Claude. A fifth agent double-checks anything that would block you |

If a step fails, the push stops and tells you what to fix. Run all three at any time with `npm run gates`.

GitHub runs the same checks again on the pull request. Skipping them on your machine (`--no-verify`) only means the pull request fails instead, where everyone can see it.

## If you are blocked

- **A reviewer is wrong:** ask the owner to look at the pull request. Don't write comments in the code to convince the reviewer; it reports those as a problem.
- **"Protected file":** only the owner changes `.github`, `.githooks`, `scripts`, `Dockerfile` and the git and Docker ignore files. Describe what you need in the pull request.
- **You committed a password:** tell the owner straight away so it can be replaced. Deleting it in a new commit is not enough, because it stays in the history.
