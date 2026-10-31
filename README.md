# Ambiance

A public, read-only NFL explorer for **2025 and 2026**: players, teams, schedules, scores, and source provenance. Built with Next.js 16, React 19, MotherDuck, browser DuckDB-Wasm, Tailwind CSS 4, and shadcn/ui. No accounts or public drafting. The app and administrator tools use JavaScript/TypeScript; no Python runtime is required.

## Run locally

Use **Node 26** to match deployment and CI, and **Bun 1.4.4**. Node 22.13+ remains supported by `engines`; `bun.lock` is the dependency lockfile.

```sh
bun install
cp -n .env.example .env.local
# Supply the server-only MotherDuck token securely; preserve existing values.
bun run dev
```

Open the local URL printed by Next.js. Set `AMBIANCE_MOTHERDUCK_TOKEN`, `AMBIANCE_MOTHERDUCK_HOST=pg.us-east-1-aws.motherduck.com`, and `AMBIANCE_MOTHERDUCK_DATABASE=my_db` in `.env.local`. `CRON_SECRET` authorizes scheduled imports, not browsing. Never expose credentials through `NEXT_PUBLIC_*`, URLs, browser code, logs, or commits.

## Architecture and routes

The server reads native published snapshots in `my_db.nfl` over certificate-verified PostgreSQL-compatible TLS. Private legacy archives and drafts remain isolated in `my_db.ambiance`. The bounded public contract is [`NflDataset`](src/lib/nfl-types.ts), served by `GET /api/nfl` and streamed into pages behind Suspense with Cache Components and Partial Prefetching.

| Route           | Content                                                          |
| --------------- | ---------------------------------------------------------------- |
| `/`             | Player search, team/position filters, sorting, 25-row pagination |
| `/players/[id]` | Biography, regular-season totals, latest team results            |
| `/teams`        | Team directory, roster counts, scored-game W–L–T                 |
| `/games`        | Schedule, scores, team/week/season-type filters                  |
| `/sources`      | Source URLs, licenses, raw row counts, retrieval times           |
| `/methodology`  | Rating formula, missing-data rules, publication metadata         |

Use `?season=2025` or `?season=2026`; omission selects the latest published season. Duplicate, unknown, or unsupported query parameters are rejected. Missing configuration/publication produces an empty state; backend failures produce an unavailable state. Invalid seasons and unknown players have not-found recovery. No invented statistics or substitute seasons are displayed. `/api/board` and `/api/draft` return **410 Gone** without private-data access.

Player search runs locally over the public projection in an in-memory DuckDB-Wasm worker, with an explicitly labeled JavaScript fallback. There is no browser MotherDuck connection, credential, or CDN fallback. Assets are pinned to `1.33.1-dev110.0`; `dev`, `build`, and `test:e2e:build` run `prepare:duckdb` to copy them from the installed package into ignored `public/duckdb/`. Do not commit generated assets.

CSS `prefers-color-scheme` and `color-scheme` follow system light/dark appearance without reload, account preferences, or a JavaScript theme bootstrap. Reduced-motion styles and keyboard-visible focus are included.

## Data and ratings

Both seasons have been imported from five core NFLverse sources: players, rosters, schedules, teams, and regular-season player statistics. [`nflread.ts`](src/lib/nflread.ts) records the verified nflreadpy revision. Additional catalog plans are not published datasets or full Python/Polars parity. See [pipeline contracts and limits](scripts/README.md).

`rating` is a within-position **production percentile**, not an NFL grade, official passer rating, prediction, or efficiency measure:

- Eligible: QB/RB/WR/TE, at least three stat-recorded regular-season games, and a finite, non-null standard **non-PPR** `fantasy_points` season total.
- Rank that total ascending within the exact position and published season. Ties receive their mean 1-based rank (`midrank`).
- Calculate `Math.round(1000 * (midrank - 1) / (N - 1)) / 10`; `N` includes every eligible player at that position, regardless of UI filters.
- `N < 2`, ineligible positions, insufficient games, or unavailable statistics yield `null` (a dash), not zero. Cumulative production favors availability.

Player totals exclude postseason; schedules retain source season types. Team W–L–T counts games with both scores across included types, not official regular-season standings. Team results do not prove player participation. This is not a live score feed.

## Refresh and release

```sh
# Offline catalog validation; no network, connection, or writes.
bun run data:refresh
# Administrator-only publication after reviewing the target.
bun run data:refresh --apply --confirm-database my_db
```

The CLI uses Node `--env-file=.env.local --import tsx scripts/import-nfl.ts`; both seasons are the default. Without an env file, use `node --import tsx scripts/import-nfl.ts --dry-run`.

Strict source validation precedes atomic raw/staging/analytics publication. Database coordination rejects concurrent/stale imports. Failures preserve the previous publication; unchanged content retains its snapshot and timestamps. Reads never download upstream assets. Historical snapshots are retained without an automatic retention job. The JSON API uses bounded HTTP caching; there is no browser polling or live-sync guarantee.

Vercel Production has the token, host, database, and `CRON_SECRET` configured. Deploying `master` activates the daily **10:00 UTC** schedule in `vercel.json`. `GET /api/cron/nfl` requires `Authorization: Bearer <CRON_SECRET>` before any importer work. Configuration and scheduling do not establish a successful scheduled run; inspect run results and publication timestamps separately.

Release through a **jj feature branch/bookmark → GitHub PR → merge to `master`**. The Git integration deploys the existing Vercel `ambiance` project, whose canonical production domain is `ambiance-five.vercel.app`. Confirm the deployed commit before treating that domain as running a particular revision. Do not use ad-hoc Vercel CLI production deployments.

## Verification

```sh
bun run lint
bun run typecheck
bun run test
bun run build
bunx playwright install chromium
bun run test:e2e:build
bun run test:e2e
```

[`checks.yml`](.github/workflows/checks.yml) uses commit-pinned actions, Node 26, and Bun 1.4.4 for lint, typecheck, unit tests, and a normal build without database credentials. `bun run test` invokes Vitest (`npm test` also works), not Bun's native runner. Recorded unit verification: 346 passed, with 2 live opt-in checks skipped.

The **25 UI + 6 instant-navigation tests** require actual published seasons and are read-only, with no database mutations. Playwright owns port **3108** and `.next-test`; normal preview/production must leave `EXPOSE_TESTING_API` unset. See [the navigation rig](instant-nav.rig.md) for prerequisites and assertions.

Optional live warehouse verification requires configured `.env.local` and explicit authorization for rollback-only lock writes:

```sh
NFL_LIVE_TEST=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/nfl-live.test.ts
```

These two checks passed separately: native aggregates/publication consistency and concurrency/stale-run rejection. The lock check updates rows inside transactions that are rolled back; it does not import or publish data and is not part of the read-only browser suite.

## Private legacy retention

The completed local/cloud-development archive migration preserved **614 documents: 44 drafts, 1 snapshot, 568 players, 1 head**. The 30 existing MotherDuck drafts were unchanged; an idempotent rerun inserted nothing. Migration verification passed 72 unit tests, and `--verify-only` matched all original documents/checksums without database or source writes.

Owner-only artifacts remain ignored under `data/private-legacy-migration/`. Never publish exports, keys, row data, or source fingerprints. Archives, Convex references, and legacy board models are administrator/code references, not public APIs or setup requirements. The migration utility uses `fflate` with bounded JavaScript ZIP/ZIP64 validation.
