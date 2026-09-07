# Draft ingestion (Node only)

`build-board.ts` replaces Python draft ingestion/model execution. It produces offline inputs for the Next.js/MotherDuck app; it does not connect to a database or deploy anything. `import-motherduck.ts` separately validates and publishes board artifacts.

## Runtime

Use `bun install`; `bun.lock` is the only current lockfile. The root package.json and lockfile install these ingestion dependencies:

- `cheerio@1.2.0`
- `csv-parse@7.0.3`
- `hyparquet@1.32.0`
- `hyparquet-compressors@1.1.2`
- `pdfjs-dist@6.4.299`

Tooling: `tsx`, `typescript`, `@types/node`, and `vitest`. Use Node **22.13+ or 24+** (PDF.js requirement; validated on Node 24.19.0).

Editorial inputs are tracked in `src/data/draft-context.json`; generated artifacts and raw downloads under root `/data/` remain ignored.

```sh
bun run data:build --season 2026
bun run data:build --season 2026 --offline
bun run data:build --help
bunx vitest run tests/model.test.ts
```

Default output is `data/draft/draft-board.json`, with `draft-board.csv` and `source-audit.json`. The Next app replaces the old standalone HTML renderer; this script neither needs nor emits the legacy HTML/JS assets. The canonical JSON is replaced atomically only after a successful complete build. JSON rejects non-finite model values.

Use `--output PATH` to select output and its `raw/` cache. Use `--raw PATH` to read a separate existing raw cache without copying it:

```sh
bun run data:build --season 2026 --offline \
  --raw data/draft/raw --output /tmp/ambiance-board
```

The executable script also works directly when `tsx` is installed. Roster switches are `--teams`, `--rb`, `--wr`, `--te`, `--flex`, `--bench`, `--kicker`, `--dst`; one QB and four-point passing TDs remain enforced. `--news-limit 0` disables news requests for an online run.

## MotherDuck publication

The PostgreSQL-compatible endpoint passed certificate-verified TLS checks. The preserved 568-player board was imported successfully, and live save/read/isolation and concurrent revision checks passed.

Configure `AMBIANCE_MOTHERDUCK_HOST=pg.us-east-1-aws.motherduck.com` and `AMBIANCE_MOTHERDUCK_DATABASE=my_db`. Supply `AMBIANCE_MOTHERDUCK_TOKEN` securely as a server-only read/write token; it already exists as a Vercel secret. Never use `NEXT_PUBLIC_*` or put credentials in commands, URLs, or documentation. Local apply reads `.env.local`. The database must already exist; app tables use `my_db.ambiance`, not `main`.

```sh
# Offline validation is the default: no credentials, connection, or writes.
node --import tsx scripts/import-motherduck.ts --dry-run
# Authorized remote apply; the confirmation must match the configured database.
node --env-file=.env.local --import tsx scripts/import-motherduck.ts --apply --confirm-database my_db
```

Use `--file PATH` for a different board JSON artifact. `--apply` and `--dry-run` are mutually exclusive. Apply creates additive tables and publishes atomically in SQL transactions. Immutable snapshots and existing drafts are retained. Saves compare the expected revision and update the shared board head inside the transaction, serializing against publication to prevent publish/save write skew. Private capabilities are stored only as SHA256 hashes. Publication leaves old drafts bound to their original snapshot; access reports `BOARD_CHANGED` rather than silently rebinding them. An uncertain commit must be reconciled by reading, not automatically replayed.

`bun run data:import` invokes `node --env-file=.env.local --import tsx scripts/import-motherduck.ts` and defaults to offline validation. The old `scripts/import-board.ts` remains only as a legacy Convex migration reference.

Convex source and tests remain legacy migration references, not active runtime. Existing Convex draft records have not been migrated or deleted. This importer handles board artifacts, not Convex draft documents. Snapshot-bound Convex backups reject mismatched snapshot IDs and require a separate reviewed conversion or migration; automatic restore is not promised. Version-1 backups without snapshot IDs still require season, league, and player validation.

The app reads through same-origin routes with periodic four-second polling and focus refresh, not WebSocket subscriptions. E2e draft-write tests require explicit `AMBIANCE_E2E_DATABASE=my_db` and independent verification of the server target. They use isolated random capabilities and retain records without destructive cleanup; see [the navigation rig](../instant-nav.rig.md).

The requested Vercel CLI deployment is a preview of the existing `ambiance` project, not production. Importing does not deploy the app. Keep the testing API disabled for the preview; no deployment success is claimed here.

## Preserved behavior

- Nineteen source jobs, four concurrent downloads, 45-second HTTP timeout, HTTP errors recorded per source, temporary-file replacement, required-source fail-closed validation.
- FantasyPros PPR preseason ECR, distinct market order and true ADP, positional points; ESPN projections and 32 current/prior coaching staffs; Sleeper state/rosters/injury designations; nflverse three-year weekly stats and two-year injury history; ffopportunity expected workload; identity joins and editorial context.
- Native CSV refreshes for DynastyProcess tables; both those CSVs and existing Python-produced Parquet caches work offline. Parquet compression is handled entirely in Node, including Zstandard.
- Explicit source retrieval/publication dates and fixed editorial review date. Offline reads do not refresh timestamps or make network requests. A failed online refresh cannot promote old cached bytes to a fresh success.
- PPR component scoring, playoffs exclusion, injury/rest filtering and week deduplication, weighted history/trend/opportunity signals with caps and context discounts, planned games, flex-aware replacement, VOR/ECR blend, specialists, and editorial minimum rounds.
- News remains attributed evidence rather than a projection adjustment. Failed/no-headline statuses survive caching.

The pure browser-safe model lives in `src/lib/model.ts`; `src/lib/sources.ts` is Node-only. Both use strict TypeScript and preserve the board's snake_case data schema.

### Numerical parity and corrected legacy behavior

The saved 2026 raw-cache rebuild matches all **568 player ranks**, coverage, baseline players/points, projections, current/prior coaching staffs, injury/status, ADP/market data, headlines, and source dates. Floating-point aggregation differs from Polars SIMD at some half-cent boundaries. The regression allows at most **0.01** of score/history-signal drift while requiring exact draft order; in the saved fixture one player's score differs by 0.01. Weighted summation and ties-to-even rounding otherwise preserve Python behavior.

The legacy model accidentally assigned the aggregate opportunity for **null player IDs** to unmatched players (including defenses/kickers). This port intentionally leaves unmatched opportunity data `null`; it does not treat unidentified aggregate rows as individual evidence.

The saved-cache integration test automatically skips when the ignored raw cache is absent. Set `DRAFT_FIXTURE_ROOT` to a directory containing `raw/manifest.json` and the reference `draft-board.json` to run it elsewhere. Unit tests cover failure manifests, offline timestamps, old-output preservation, bounded concurrency, parsers, model rules, and rounding without live network access.

## Retired generic database tools

The removed Python package also contained generic DuckDB tools, separate from the draft application. These are **not recreated**:

- `show_tables`, `export_tables`: inspect/export the local `data/nfl_data.db` DuckDB tables.
- `sync_nfl_data_db`: load all-season depth charts, fantasy opportunity/rankings, participation, Next Gen passing/receiving/rushing, FTN charting, and snap counts into DuckDB, then build derived tables.
- `update_annual_receiving_table`, `update_annual_rushing_table`, `update_annual_passing_table`: latest-season ordered Next Gen views/tables.
- `update_weekly_receiving_table`, `update_weekly_rushing_table`, `update_weekly_passing_table`: latest-week derivatives.
- `test_fetch`: print Next Gen and nflverse sample frames/columns.

Existing ignored DuckDB data is preserved, but the old generic commands are retired. The authorized MotherDuck replacement is the draft application's persistence layer, not a revival of that all-season sync/inspection/export CLI. Reintroducing those tools would require a separately scoped design. The draft command already fetches its own needed fantasy opportunity/rankings/player stats directly.
