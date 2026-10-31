# NFLverse import operations

The active data path is NFLverse → source cache/Parquet → validated DuckDB publication → MotherDuck. The old ESPN TypeScript importer is retained for reference and tests; do not run it against this publication.

## Set up

Use Python 3.12, git and an authenticated GitHub CLI (`GH_TOKEN` in CI):

```sh
python3.12 -m venv .tooling-verification/nflverse-venv
source .tooling-verification/nflverse-venv/bin/activate
python scripts/setup-nflverse.py
pip install -r scripts/requirements-nflverse.txt -e .tooling-verification/nflreadpy
```

The setup script preserves dirty existing clones and pins nflreadpy to a reviewed commit. Dependencies are pinned in `requirements-nflverse.txt`. Downloads are public and anonymous; GitHub authentication is used for release metadata, not to bypass source access restrictions.

## Import all available history and publish

```sh
# Downloads and builds locally; does not modify MotherDuck.
python scripts/sync-nflverse.py

# Uses the existing encrypted server credential; modifies owned tables in my_db.
bunx dotenvx run -f .env.local -- python scripts/sync-nflverse.py --publish --confirm-database my_db
```

The sync command inventories all published assets and requires a complete manifest before modeling. `--max-assets` bounds acquisition work per invocation; the default is 5000. Re-run to resume. It refreshes assets whose upstream metadata changed and checksum-verifies cached files before skipping them. HTTP 401/403 failures are recorded without bypass attempts. New failures prevent publishing; the previous serving snapshot remains available.

For individual steps:

```sh
python scripts/backfill-nflverse.py --discover --retry-failed --max-assets 5000
python scripts/model-nflverse.py
python scripts/publish-nflverse.py                          # Dry-run plan
bunx dotenvx run -f .env.local -- python scripts/publish-nflverse.py --apply --confirm-database my_db
bun run data:verify                                        # Read-only smoke test
```

`data/nflverse-backfill/manifest.json` records assets, checksums, loader exceptions and licenses. `data/nflverse-serving/CURRENT.json` points to an immutable validated publication. `validation.json`, `TABLES.md` and `HANDOFF.md` beside its database record coverage, exclusions and numerical checks. All data artifacts are private/ignored and excluded from Vercel uploads.

The publisher verifies the local checksum, bulk-copies one table at a time over a verified native connection to a uniquely named temporary MotherDuck database, checks table counts, and replaces only owned tables in one transaction. It preserves unrelated schemas, including legacy `my_db.nfl`. Raw tables no longer listed by upstream are retained as history; `nflverse_meta.assets` is the authoritative inventory for the current publication. It removes its temporary database when finished. Repeating the same publication verifies existing table counts. A failed or disconnected COMMIT must be inspected before retrying; do not assume it rolled back.

Offline ingestion regression checks: `python3 -B scripts/test-nflverse.py`.

## Daily operation

`.github/workflows/data-refresh.yml` runs at 10:17 UTC on `master`, with one non-canceling publication job at a time. It restores/checks the source cache, refreshes changed files, rebuilds the serving model and publishes. Manual workflow dispatch uses the same path. GitHub schedules can be delayed; check run status and warehouse publication time instead of promising a live feed.

The repository secret `AMBIANCE_MOTHERDUCK_TOKEN` supplies the database credential; Vercel uses its own server environment with the same variable name. No token is written into cached data, command arguments, reports or source code. Source cache may be evicted safely; a cache miss performs the full download again.

Application caches expire within 15 minutes. Optional `POST /api/nfl/revalidate`, authorized with `Bearer <CRON_SECRET>`, invalidates immediately. No extra cron or source fetch runs inside Vercel. Deploying the workflow to the default branch is necessary before scheduled execution starts.

## Meaning of coverage

Raw tables include multiple releases and grains, so their total row count is **not** a count of unique games or plays. The model selects canonical weekly facts, keeps REG/POST distinct, audits unmatched rows, and checks referential integrity and aggregate consistency. Only schedule-backed seasons appear in the public season picker. Missing metrics are not zero-filled. FTN and unverified-license variants stay private; broad repository licenses are not silently treated as licenses for every underlying dataset.
