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
With the pinned DuckDB environment, `python -B scripts/test-publish-sql.py` verifies bounded raw-table transfers preserve every row, including nulls and nested values. Large immutable raw tables are uploaded in 50,000-row batches; serving tables and final publication still use the same atomic validation boundary.

## Daily operation

`.github/workflows/data-refresh.yml` runs at 10:17 UTC on `master`, with one non-canceling publication job at a time. It restores/checks the source cache, refreshes changed files, rebuilds the serving model and publishes. Manual workflow dispatch uses the same path. GitHub schedules can be delayed; check run status and warehouse publication time instead of promising a live feed.

The repository secret `AMBIANCE_MOTHERDUCK_TOKEN` supplies the database credential; Vercel uses its own server environment with the same variable name. No token is written into cached data, command arguments, reports or source code. Source cache may be evicted safely; a cache miss performs the full download again.

Application caches expire within 15 minutes. Optional `POST /api/nfl/revalidate`, authorized with `Bearer <CRON_SECRET>`, invalidates immediately. No extra cron or source fetch runs inside Vercel. Deploying the workflow to the default branch is necessary before scheduled execution starts.

## Meaning of coverage

Raw tables include multiple releases and grains, so their total row count is **not** a count of unique games or plays. The model selects canonical weekly facts, keeps REG/POST distinct, audits unmatched rows, and checks referential integrity and aggregate consistency. The public season catalog distinguishes game-backed and roster-only historical seasons. Missing metrics are not zero-filled. FTN and unverified-license variants stay private; broad repository licenses are not silently treated as licenses for every underlying dataset.

## Reconciliation, historical identities, and source precedence

`scripts/nflverse_enrichment.py` models the additional source families. Its source hash is part of the immutable publication ID, alongside the main model and application contracts.

- Identity preference is a valid GSIS ID, a unique external-ID crosswalk, then source PFR/ESPN IDs. Legacy numeric ESPN links and PFR links resolve through `football_analytics.player_aliases`. Ambiguous aliases are withheld and recorded; games use the same unique-only policy for legacy ESPN links.
- An exact normalized name **and** birth date may bridge records only when they identify one known external player. No fuzzy or name-only cross-source match is performed. Records with no external ID receive a deterministic `roster-` local identifier. Without a birth date, it is scoped to source season, team and name, rather than asserting a continuous career. These are local identities, not invented NFL identifiers; unresolved duplicates remain possible and are visible in the identity audit.
- Biography fields independently prefer the latest weekly roster observation, annual roster, canonical weekly statistics, master player record, published PFR roster, combine, then draft record. Missing fields fall through to the next source. Master-record team, jersey and status apply only to its reported last season; they never fill earlier historical season state. Blank strings and invalid zero weights remain unknown. Height uses integer feet and bounded fractional inches. `nflverse_meta.biography_provenance` records the chosen asset for each field.
- Historical roster seasons are available even without schedules. `season_catalog` distinguishes roster-only years; they have unavailable game coverage and null game statistics. Team IDs prefixed `historical-` preserve the source abbreviation without claiming modern franchise continuity. No missing schedules or season totals are generated.
- `team_players` combines observed roster membership and game participation. Its regular-season statistics are calculated separately for each team; a traded player's full-season totals are never copied to both teams. Roster membership without game observations has unknown totals, not zeroes.
- Published snap counts supplement game participation and season summaries. All-zero snap records do not create appearances. Per-game snap percentages are not averaged into a season percentage.
- NGS metrics use the published REG `week=0` season observation. PFR advanced metrics prefer a unique published aggregate across teams, then a unique single-team row. Ambiguous multiple-team rate rows remain raw-only rather than being averaged or added. Draft and combine observations are labeled by event year and never enter career counting totals.
- Source percentage units are explicit: NGS `rush_pct_over_expected` and PFR `drop_percent`, defensive `cmp_percent`, and `m_tkl_percent` are converted from fractions to percentages. Already-percent fields are unchanged. Source anomalies such as a pressure percentage above 100 are retained and flagged, not clamped. Definitions and exceptions are stored in `metric_definitions`, `enrichment_ambiguities`, and `enrichment_quality_flags`.

`nflverse_meta.source_usage` inventories every raw variant, including injuries, depth charts, contracts, trades, officials, participation and fantasy sources. It states whether each is serving, overlapping/versioned raw context, or outside the public licensing boundary. Historical game/stat coverage remains limited by actual published source availability; additional raw variants are not automatically independent corroboration.

The 2026-10-31 publication passes 354 source/model checks and expands player-season records from 67,685 to 142,143, retains every previously served player-season ID, and adds 71,027 roster-only historical player-seasons across a 1920–2026 catalog. It supplies 151,037 team memberships and supplemental metrics for 75,238 player-seasons. In the existing player-season cohort it fills 23,064 missing college fields, 829 headshots, 15 heights and seven weights; blank colleges and zero weights are normalized to unknown. It also corrects 63,521 fractional-feet height strings. The publication's JSON reports are the authoritative, updated counts after subsequent refreshes.

Run `python -B scripts/test-enrichment.py` in the pinned ingestion environment for offline height, percentage-unit, team-summary, postseason participation, historical-state and portable-lineage checks. The full model additionally verifies alias/enrichment uniqueness, finite metrics, historical coverage, team-specific totals, and public response limits.

## Portable raw storage and refresh fingerprints

Raw format version 2 stores `_source_path` and `nflverse_meta.files.path` relative to the raw-data root. Absolute paths are used only while reading local Parquet. This keeps lineage valid when a scheduled CI run reuses an unchanged raw table originally uploaded from another machine.

The validation receipt contains `raw_table_fingerprints`, computed from the raw-format version and every variant's asset ID, relative Parquet path, SHA-256, byte count and row count. Changes to raw materialization semantics must bump `RAW_FORMAT_VERSION`. Serving and metadata models are always rebuilt; matching raw fingerprints are an optimization, not permission to skip row-count validation.
