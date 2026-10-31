# Ambiance

A read-only NFL explorer built with Next.js 16, React 19, MotherDuck, Tailwind CSS 4, shadcn/ui, and Recharts. TypeScript throughout; Bun runs tooling and native tests, Node runs Next.js. No Python, browser DuckDB/WASM, accounts, or public data writes.

## Status: finish code, pause ingestion

New direct-source ingestion is paused following ESPN's terms restriction, NFL Next Gen Stats returning 401, and Pro Football Reference returning 403. No historical or current direct-source data has been imported into the new football warehouse. Production remains at `19535f33`; this work is not deployed, and the PR stays unmerged while the football warehouse is empty.

The existing production daily cron is still enabled; pausing this branch does not disable it. To stop that legacy refresh without redeploying, use [Vercel → Settings → Cron Jobs → Disable Cron Jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs).

Future imports require approved source permission **and** explicit operator write flags. Endpoint availability is not permission. Do not bypass access restrictions or substitute NFLverse/GitHub datasets. Synthetic tests and same-source consistency checks are not independent corroboration.

## Local development

Use Node 24 and Bun 1.4.4 to match CI (`engines` supports Node 22.13+).

```sh
bun install --frozen-lockfile
cp -n .env.example .env.local
bun run dev
```

Open the URL printed by Next.js. Without configured/published data, expect empty or unavailable states—not sample statistics. Server-only configuration:

- `AMBIANCE_MOTHERDUCK_TOKEN`: database credential.
- `AMBIANCE_MOTHERDUCK_HOST`: `pg.us-east-1-aws.motherduck.com`.
- `AMBIANCE_MOTHERDUCK_DATABASE`: `my_db`.
- Keep `FOOTBALL_IMPORT_ENABLED=false`; browsing needs no import enablement.

Package scripts load `.env.local` through dotenvx and allow a missing file. For owner-managed [dotenvx encryption](https://dotenvx.com/docs/quickstart/):

```sh
# Owner-only setup; changes the env file, not the database.
bunx dotenvx encrypt -f .env.local
bun run dev
```

Keep `.env.keys` private; supply `DOTENV_PRIVATE_KEY_LOCAL` through a secure environment when the key file is unavailable. Never put credentials in `NEXT_PUBLIC_*`, command arguments, URLs, logs, or commits. The local environment has been encrypted and round-trip verified; deploy keys are not committed. Each checkout still needs its own secure key setup.

## App and architecture

| Surface                 | Implemented behavior when data is available                             |
| ----------------------- | ----------------------------------------------------------------------- |
| `/`                     | Server-backed player search, season/team/position filters, 25-row pages |
| `/players/[id]`         | Biography, recent-game and season charts, partial career history        |
| `/teams`, `/teams/[id]` | Directory, roster, schedule, score trends and season history            |
| `/games`, `/games/[id]` | Schedule, scores, comparison charts, box scores and scoring plays       |

Profiles use source-provided team colors, logos, and player images with fallbacks. Missing statistics remain unknown, not zero; PRE/REG/POST and partial histories stay distinct. Logos/headshots retain third-party rights; no endorsement or redistribution license is asserted.

Next.js server components and `/api/nfl` routes read MotherDuck through a certificate-verified PostgreSQL-compatible connection. Parameterized player search returns at most 50 rows per request; Next cache scopes cache normalized search and bounded profiles. Browsing never fetches upstream football datasets or sends database credentials to the browser. There is no live-feed guarantee. Retired `/api/board` and `/api/draft` return 410.

| Schema in `my_db`    | Responsibility                                                               |
| -------------------- | ---------------------------------------------------------------------------- |
| `football_raw`       | Source response observations and import runs                                 |
| `football_staging`   | Parsed entities, game facts, coverage, validations and resumable checkpoints |
| `football_analytics` | Searchable players and observed player/team aggregates                       |

Incremental batches publish facts, aggregates, coverage and checkpoints transactionally. Historical backfill is bounded and resumable, not a full-history promise. Coverage distinguishes indexed events, imported summaries, box scores and plays: `complete` means the index scan finished, not that every detail exists. Same-source season totals can flag inconsistencies, not independently verify them. The new path does not serve legacy `my_db.nfl` data. Its nine tables are retained for the existing production app. The seven obsolete `ambiance` draft/archive tables were removed after a checksum-verified private backup under ignored `data/legacy-cleanup-*`.

## Commands and ownership

```sh
bun run lint
bun run typecheck
bun test
bun run build
bunx playwright test --list
bun run data:refresh --dry-run
```

| Area                                | Maintainer entry points                                            |
| ----------------------------------- | ------------------------------------------------------------------ |
| UI and charts                       | `src/app`, `src/components`                                        |
| Public reads/cache/API              | `src/lib/nfl-store.ts`, `src/lib/nfl-server.ts`, `src/app/api/nfl` |
| Source adapters and warehouse       | `src/lib/football`, [operator commands](scripts/README.md)         |
| Offline tests and isolated fixtures | [test guide](__tests__/README.md)                                  |

Data owners approve source rights and writes; release owners control merge/deployment. Local checks do not authorize ingestion or release.
