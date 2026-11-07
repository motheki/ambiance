# Current backend: Convex

Use [CONVEX.md](CONVEX.md) for current refresh, import, verification and recovery commands. The MotherDuck and Python instructions below are historical recovery references; they are not the production refresh path.

# NFLverse import operations

The active path is published NFLverse Parquet/CSV → MotherDuck staging → validated serving tables. TypeScript inventories sources and orchestrates the SQL in `scripts/nflverse/sql/`. No local database publication or external loader checkout is required. The retired ESPN importer remains disabled.

## Commands

Enter `devenv shell`, then install dependencies with `bun install --frozen-lockfile`. Scripts use Node 24 and dotenvx for `.env.local`. Set `AMBIANCE_MOTHERDUCK_TOKEN` for database operations; `GH_TOKEN` is optional locally and supplies GitHub metadata access in CI. Tokens are never sent to data download URLs.

```sh
bun run data:refresh                                       # Inventory only; no database connection
bun run data:refresh --validate                            # Build/check a temporary MotherDuck database
bun run data:refresh --publish --confirm-database my_db     # Validate and replace owned serving tables
bun run data:verify                                        # Read-only receipt/table-count verification
```

`--validate` creates and deletes a uniquely named remote staging database, but does not replace serving tables. It requires a write-capable token and incurs warehouse work. Neither shell entry nor a normal app build runs ingestion. Run publication only through one operator or the serialized GitHub workflow.

## Source scope and provenance

Discovery paginates NFLverse and ffopportunity release metadata and pins DynastyProcess files to a Git commit. It prefers Parquet to duplicate CSV files, keeps different releases/grains separate, and rejects missing or ambiguous canonical inputs. MotherDuck reads the public source URLs directly. Private raw tables retain source URLs, release descriptions, license boundaries, version fingerprints and retrieval times. The full inventory, including exclusions, is stored in `nflverse_meta.metadata_files`.

RDS-only archives are explicitly excluded from new refreshes. Existing raw archive tables are preserved; their records are not counted as newly refreshed assets. Canonical serving inputs and supplemental season observations use published Parquet/CSV variants. There is no claim that unsupported archives stay current. New formats or renamed canonical variants require a reviewed SQL/inventory change; a missing required table stops publication.

The current pipeline records upstream asset versions/digests, not independent byte checksums. `nflverse_meta.files.path` is a source URL; `bytes` and `sha256` are null when not independently measured. File-format version 3 fingerprints cover every asset ID and upstream version in a variant. Only matching fingerprints plus verified physical row counts permit raw-table reuse. Earlier publication formats rebuild raw inputs on their first refresh. No local download cache is needed.

FTN/share-alike and unverified-license variants stay private. Serving model checks require CC-BY-4.0 for each selected source family. The current `nflverse_meta.assets` table is the authoritative refresh inventory; raw tables no longer inventoried are retained as archival data.

## Model and publication

The SQL files retain source-aware identity resolution, biography precedence, team-specific traded-player totals, historical roster seasons, and explicit percentage conversions. Missing statistics remain unknown. Canonical weekly facts alone drive additive totals; overlapping seasonal variants and rate measurements are never summed. REG and POST stay distinct. Biography provenance, ambiguous aliases, exclusions, source usage and metric definitions remain queryable.

`model.ts` uses the application DDL, aggregate models and validation SQL directly from `src/lib/football/sql.ts`. Intermediate tables, views and macros live in the remote staging database's `main` schema; only the five owned schemas are published. Per-season profile construction and validation bound JSON work. Any failing source/model check aborts before publication.

After validation, discovery runs again to catch source changes during the build. The publisher fences against concurrent or older publications, copies owned tables inside one transaction, and checks every table count before COMMIT. Unrelated schemas, including `my_db.nfl`, are untouched. A pre-commit failure rolls back. A failed/disconnected COMMIT has an unknown outcome: the script retains the staging database and prints its name and publication ID for inspection. It does not automatically retry. Inspect `my_db.nflverse_meta.publications` before deciding whether to rerun; remove only that run's staging database after resolving the outcome.

Successful and ordinary failed builds remove their staging database. Abrupt process termination can leave an `ambiance_build_*` database; verify it is not in use before deleting it. Validation receipts are stored in MotherDuck rather than ignored local files.

## Daily operation and checks

`.github/workflows/data-refresh.yml` runs at 10:17 UTC on `master`, with one non-canceling publication job at a time. It installs the locked TypeScript dependencies, runs offline tests, and invokes the same refresh command. Configure the repository secret `AMBIANCE_MOTHERDUCK_TOKEN`. Deploying the workflow to the default branch enables the schedule; schedules may be delayed.

Application caches expire within 15 minutes. Optional authenticated `POST /api/nfl/revalidate` invalidates them immediately. No source acquisition runs inside Vercel.

`bun test` runs offline unit and integration checks, including inventory selection, source/version fingerprints, publication fencing, rollback behavior, and unknown COMMIT handling. No credentials or production data are required. `bun run data:verify` checks the published receipt and table counts; it is an operator diagnostic, not an application end-to-end test.

## Database access outages

If all data pages show “Data is temporarily unavailable,” check the server logs or run `bun run data:verify`. The connection boundary emits `[motherduck] Backend operation failed` with an allowlisted reason, without logging raw driver messages, credentials, query data, or stacks. Public responses remain generic.

`TRIAL_EXPIRED` means MotherDuck reported that the organization's trial ended. An organization admin must select a plan in [MotherDuck](https://app.motherduck.com) to restore access. Redeploying the app, rotating the token, or rerunning ingestion does not resolve this account restriction. After access is restored, run the read-only verification command and check Players, Teams, and Games in production. Allow existing caches to expire or use the authenticated revalidation endpoint.

`BACKEND_UNAVAILABLE` is an unclassified backend failure, not proof of an expired trial. Check the configured destination, account access, and network connectivity without printing tokens or raw driver errors into shared logs.
