# Convex migration and operations

The application reads Convex exclusively. Local DuckDB is an offline modeling tool; MotherDuck credentials are unnecessary for the app or current refresh workflow. Old MotherDuck scripts remain only for historical recovery and SQL-contract tests.

The connected project is `trevoropiyo-s-projects/convex-amber-pocket`: production `trustworthy-aardvark-731`, development `shiny-retriever-727`. Always name the destination explicitly. Vercel supplies the production/preview deploy key and `convex deploy` supplies `NEXT_PUBLIC_CONVEX_URL` to the Next build.

## Recover an existing validated snapshot

```sh
bun run data:export /private/path/my_db.duckdb /private/path/validation.json data/convex-export
bun run data:import data/convex-export trustworthy-aardvark-731 --confirm=trustworthy-aardvark-731 /private/path/source.duckdb.gz
bun run data:verify /private/path/my_db.duckdb data/convex-export trustworthy-aardvark-731
```

The export records the source SHA-256. Compare it with the trusted snapshot receipt before import. The optional gzip archive must be that same source file. It is split into private 8 MiB Convex storage objects; their hashes, order and sizes are verified. No public query returns these objects or their URLs. A Convex export with file storage preserves the archive and `footballArchives` ordering; concatenate the parts in order and gunzip to recover the original DuckDB file, then verify the manifest's SHA-256.

Imports are resumable using deterministic batch numbers and hashes. Rerun the exact command against the same export after a transport interruption. Changed batches fail closed. Never reuse a publication ID for altered data. Active publications cannot be modified. A single atomic mutation changes the active pointer only after contiguous batch counts and archive receipts reconcile. Failed uploads remain inactive. Do not delete incomplete data until the interruption has been diagnosed.

`data:verify` compares every season dataset and total count against the original warehouse, representative player/team/game profiles, and regular/postseason, career, team, rate, and per-game questions. It writes `verification.json` locally. It does not mutate either database.

## Rebuild without MotherDuck

```sh
# Read-only discovery; no database writes:
bun run data:refresh
# Fetch supported upstream assets, build local tables, validate, export, publish, verify:
bun run data:refresh --publish --deployment trustworthy-aardvark-731 --confirm-deployment trustworthy-aardvark-731
```

This reuses `scripts/nflverse/catalog.ts`, the TypeScript port of NFLreadpy acquisition, and the existing SQL modeling/validation rules. Published Parquet/CSV assets are fetched directly by native DuckDB into a temporary local database. Asset provenance, source precedence, license exclusions, coverage, aliases and null semantics are retained. A second inventory check rejects upstream changes during a build. Local snapshots with matching raw fingerprints can reuse unchanged tables.

Heavy acquisition and SQL modeling run in GitHub Actions, outside Convex/Vercel function resource limits. Convex owns all application queries, name search, question evaluation, bounded import mutations, archive storage and atomic publication. The daily workflow runs at 10:17 UTC (04:17 CST / 05:17 CDT; scheduled starts can be delayed by GitHub) and uses repository secret `CONVEX_DEPLOY_KEY`; only this trusted master-branch job gets the key. The job checks for that secret before downloading data. Operator scripts can alternatively use the saved Convex CLI login.

If the source inventory changes during modeling, `data:refresh` discards the staging database and tries again with a newly discovered inventory, up to three total attempts. This retry happens before export or Convex publication. Validation errors, unknown commit outcomes, upload failures and verification failures stop immediately; they are not automatically replayed. A source that keeps changing leaves the previous publication active and the job failed for investigation.

After parity succeeds, the workflow removes the previous serving projections in bounded mutations. It never removes the active publication or source archives. Keep the local warehouse/receipts for recovery. Refreshes temporarily require room for both publications; account for this and database/index overhead in Convex usage. The initial source archive is retained as the migration baseline; routine refreshes do not duplicate it. Monitor storage and bandwidth in the connected project's dashboard.

## Serving and previews

Views are immutable gzip-compressed JSON documents indexed by publication and key. Compression keeps 2.2 GB of projected JSON around 259 MB before Convex document/index overhead. Each compressed document is limited to 900 KB and decoded content to 8 MiB. Public queries return validated, bounded shapes and never scan the entire warehouse. Missing values stay null; observed zeros and REG/POST scopes remain distinct.

A new preview deployment has no football publication until explicitly seeded. Preview builds must not read or write production implicitly. Seed a small representative dataset or import the snapshot into the selected preview only when its storage is intended. Production deployment uses the connected production database already populated by the migration.

Next cache entries refresh within 15 minutes (source inventory within one hour), or immediately through authenticated `POST /api/nfl/revalidate`. The retired cron endpoint returns 410 and cannot write legacy ESPN data.
