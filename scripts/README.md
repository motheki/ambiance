# NFL ingestion and administrator scripts

The active public pipeline is TypeScript/Node: [`import-nfl.ts`](import-nfl.ts) publishes NFLverse data to the existing MotherDuck database. It requires no Python, local DuckDB database, Convex service, or public mutation endpoint. Use Node 26 to match deployment and CI, Bun 1.4.4, `bun install`, and the tracked `bun.lock`. Node 22.13+ remains supported by `engines`.

## Public NFL refresh

```sh
cp -n .env.example .env.local
# Preserve existing values; supply the server-only token securely.
bun run data:refresh
bun run data:refresh --seasons 2025,2026 --dry-run
# Only after authorizing the remote write:
bun run data:refresh --apply --confirm-database my_db
```

`data:refresh` expands to `node --env-file=.env.local --import tsx scripts/import-nfl.ts`. Dry-run is the default and only validates the finite source catalog; it does not fetch assets, validate live schemas, connect to MotherDuck, or write anything. To inspect plans without an env file:

```sh
node --import tsx scripts/import-nfl.ts --dry-run
node --import tsx scripts/import-nfl.ts --help
```

`--seasons` accepts one or both of `2025,2026`, without duplicates; both are the default. `--apply` and `--dry-run` are mutually exclusive. Apply requires both `--confirm-database my_db` and `AMBIANCE_MOTHERDUCK_DATABASE=my_db`. The database must already exist. Set `AMBIANCE_MOTHERDUCK_HOST` to the regional PG endpoint and supply `AMBIANCE_MOTHERDUCK_TOKEN` only through the server environment. Certificate verification is enabled; credentials never belong in command arguments, public assets, or URLs.

Updated sources for both public seasons have been imported. Inspect publication metadata and source observation timestamps to determine freshness.

## Source contracts and coverage

[`src/lib/nflread.ts`](../src/lib/nflread.ts) records verification against public nflverse/nflreadpy revision `e7e87b2ef626b8672279db25432b1554ee13348a` and release schemas on 2026-10-31. These are narrow TypeScript loaders/query plans, not a Python/Polars package replacement.

| Core loader       | Catalog asset                                | Publication use                                                               |
| ----------------- | -------------------------------------------- | ----------------------------------------------------------------------------- |
| `loadPlayers`     | `players/players.parquet`                    | Global biography directory; only relevant players reach the public projection |
| `loadRosters`     | `rosters/roster_YEAR.parquet`                | Season-filtered roster identities, team, position, and status                 |
| `loadSchedules`   | `schedules/games.parquet`                    | Multi-season asset filtered to the requested season                           |
| `loadTeams`       | `teams/teams_colors_logos.parquet`           | Global team metadata, with aliases canonicalized                              |
| `loadPlayerStats` | `stats_player/stats_player_reg_YEAR.parquet` | Regular-season totals; importer explicitly selects `summaryLevel: "reg"`      |

The exported player-stats wrapper defaults to weekly data; the importer does not. It uses the shared `nflLoadPlan` catalog to land sources natively in MotherDuck rather than calling the wrappers to transfer every raw column through Node.

Additional plans cover team stats, play-by-play, snap counts, Next Gen stats, and weekly rosters. They are not part of the published browser dataset. Next Gen uses one multi-season asset per stat type, filtered in SQL—not a per-year filename. CSV Next Gen assets use `.csv.gz`. Catalog URL construction does not prove an asset exists.

There is no all-seasons boolean expansion, Python/Polars runtime, disk cache, name-cleaning parity, or recreated generic sync/export CLI. Bulk sources belong server-side. The optional trusted WASM catalog adapter is not the app's search path; it supports only explicitly opted-in teams/rosters plans and does not bound download size merely by limiting returned rows.

NFLverse data is attributed under CC-BY-4.0. Logos and headshots retain third-party rights; no NFL endorsement is implied. Source `rows` counts native raw rows landed: global for players/teams and season-filtered for rosters/stats/schedules. Unattributed null-ID statistics buckets can contribute to source counts but are excluded from public players. `retrievedAt` is the importer observation time, not upstream last-modified time.

## Warehouse and publication guarantees

The public store touches only `my_db.nfl`; it does not read or mutate `my_db.ambiance` archives or drafts.

| Layer        | Native tables                                                          |
| ------------ | ---------------------------------------------------------------------- |
| Coordination | `import_lock`                                                          |
| Raw          | `raw_sources`, `raw_rows`                                              |
| Staging      | `staging_batches`, `staging_players`, `staging_teams`, `staging_games` |
| Analytics    | `analytics_snapshots`, `analytics_head`                                |

- Additive schema setup precedes the import transaction. A singleton-row write and invocation timestamp fence competing/stale runs before source loading.
- Required columns, nonempty bounded raw inputs, identities, values, and the public projection are validated. Oversized inputs are rejected, not silently truncated. The public contract caps players at 4,000 and the serialized dataset at 4 MiB.
- A roster 404 marks that requested season unavailable. Missing stats may produce a roster-only season with null statistics, but cannot downgrade an already published stats-bearing season. Timeouts, rate limits, other source failures, and malformed data fail the run.
- Raw rows, staging data, analytics snapshots, and applicable season heads commit together. Readers observe committed publication state; failed runs do not replace it. This is atomic publication, not a promise that upstream releases change simultaneously.
- Unchanged content retains snapshot IDs and original timestamps. Prior snapshots are retained; there is no retention job. An uncertain COMMIT result is not automatically replayed.
- Request-time serving reads native snapshots, never upstream source URLs. The public JSON route returns a bounded projection with `max-age=60`, `s-maxage=300`, and `stale-while-revalidate=60`; missing/error responses are `no-store`.

The browser-safe contract is [`nfl-types.ts`](../src/lib/nfl-types.ts); transformations and validation are in [`nfl-transform.ts`](../src/lib/nfl-transform.ts). Ratings use standard non-PPR season totals and the exact within-position production-percentile formula documented in the [root README](../README.md#data-and-ratings), not the legacy fantasy draft model.

## Browser assets

```sh
bun run prepare:duckdb
```

[`prepare-duckdb.mjs`](prepare-duckdb.mjs) verifies installed `@duckdb/duckdb-wasm` version `1.33.1-dev110.0`, then copies `duckdb-base.wasm` and `duckdb-browser-base.worker.js` into `public/duckdb/1.33.1-dev110.0/`. This generated directory is ignored. The script makes no downloads and uses no credentials. Update its pin and the pin in `src/lib/nfl-wasm.ts` together only after reviewing bundle/API changes.

`dev`, `build`, and `test:e2e:build` already run preparation. The worker uses only the bounded public player projection in memory, with parameterized local search queries and no MotherDuck connection or CDN fallback. Compatibility fallback is explicitly labeled, not evidence that WASM passed verification.

## Scheduled refresh and release

`vercel.json` configures the daily `0 10 * * *` schedule (10:00 UTC) for `GET /api/cron/nfl`, activated by the `master` production deployment. The route checks `Authorization: Bearer <CRON_SECRET>` before any importer work and returns 401 if missing or invalid. Its `maxDuration` is 240 seconds; the hosting plan must support that duration. Never test the authorized endpoint as part of a read-only browser suite.

Vercel Production has the server-only MotherDuck token, host, database, and `CRON_SECRET` configured. Keep secrets out of `NEXT_PUBLIC_*`. Configuration, scheduling, and deployment success do not establish a successful refresh; inspect run results and publication metadata separately.

Use a jj feature branch/bookmark and GitHub PR, then merge to `master` for the existing Vercel `ambiance` Git integration to deploy. The canonical production domain is `ambiance-five.vercel.app`; confirm its deployed commit before validating a revision there. Do not use ad-hoc Vercel CLI production deployments. Importing data does not deploy the app.

## Private legacy archive and retained tools

The completed local and cloud-development migration archived **614 documents: 44 drafts, 1 snapshot, 568 players, and 1 head**. The **30 existing MotherDuck drafts remained unchanged**; the idempotent rerun inserted nothing.

Keep exports, manifests, and verification artifacts owner-only under ignored `data/private-legacy-migration/`. Do not copy keys, row data, or exact source fingerprints into documentation or public assets. Retention/deletion belongs to the migration owner. Archives are private preservation, not live draft promotion or public restore support.

| Retained script/model                              | Status                                                                                                                                                        |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `migrate-convex-drafts.ts` / `data:migrate-drafts` | Private append-only archive utility; defaults to offline dry-run, supports read-only verification, and requires explicit target/source confirmation for apply |
| `build-board.ts` / `data:build`                    | Legacy Node board builder; JSON/CSV/audit artifacts under ignored `data/draft/`, not the public NFL dataset                                                   |
| `import-motherduck.ts` / `data:import`             | Legacy administrator board-artifact importer targeting `my_db.ambiance`, not `my_db.nfl`                                                                      |
| `import-board.ts`, Convex source/tests             | Legacy references; not active app setup or runtime                                                                                                            |
| `src/lib/model.ts`, `src/lib/sources.ts`           | Preserved draft scoring/source references; not public production-percentile scoring                                                                           |

The retained migration utility uses `fflate` (dependency range `^0.8.3`) with bounded, in-memory ZIP/ZIP64 validation. The app, NFL ingestion, and administrator migration tools are JavaScript/TypeScript; no Python runtime is required. Recorded migration verification passed 72 unit tests, and `--verify-only` matched all 614 original documents and all checksums without database or source writes. No new migration execution or Convex setup is required to run the explorer. `/api/board` and `/api/draft` return 410 without database access.

## Verification scope

[`checks.yml`](../.github/workflows/checks.yml) runs lint, typecheck, unit tests, and a normal build with commit-pinned actions, Node 26, and Bun 1.4.4. CI requires no database credentials.

```sh
bun run lint
bun run typecheck
bun run test
bun run build
```

`bun run test` invokes Vitest. Recorded unit verification passed 346 tests with 2 live opt-in checks skipped. Some retained legacy tests use optional ignored fixtures and are not evidence of current NFL behavior.

```sh
bunx playwright install chromium
bun run test:e2e:build
bun run test:e2e
```

The 24 UI and 6 instant tests exercise actual published seasons without MotherDuck mutations or a draft-write opt-in. They include invalid-query season-shortcut recovery; see [instant-nav.rig.md](../instant-nav.rig.md) for the local server and test-only configuration.

Optional live verification is separate from CI and browser tests:

```sh
NFL_LIVE_TEST=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/nfl-live.test.ts
```

Both live checks passed separately: native raw/staging aggregates agree with the public projection, and concurrency/stale-run guards reject conflicting publishers. This command requires configured `.env.local` and authorization for lock-row writes inside transactions that are rolled back. It does not import or publish data, but it is not strictly read-only.
