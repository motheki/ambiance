# Data and application contract

Convex owns source acquisition, modeling, persistence and football queries. Next.js serves cached projections; browser components receive only the data needed for display.

## Boundaries

| Layer        | Implementation                                               | Responsibility                                                                   |
| ------------ | ------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| Acquisition  | `convex/nflverse/source.ts`                                  | Public Parquet downloads and bounded selected-column decoding in action memory   |
| Modeling     | `convex/nflverse/model.ts` and helpers                       | Season identities, weekly facts, statistics, coverage and source receipts        |
| Planning     | `convex/nflverse/compact_projection.ts`, `convex/compact.ts` | Compact numeric facts, deterministic content hashes, indexes and typed manifests |
| Refresh      | `convex/nflverse/refresh.ts`, `refresh_runner.ts`            | Validate, compare, admit, write bounded changes and publish atomically           |
| Persistence  | `convex/nflverse/storage.ts`, `convex/schema.ts`             | Native content, season pointers, leases, accounting and bounded cleanup          |
| Reads        | `convex/read.ts`, `football.ts`, `questions.ts`              | Indexed snapshot reads, bounded search, questions and signed play cursors        |
| Web boundary | `src/lib/convex-store.ts`, `nfl-server.ts`                   | Public Convex queries, validation, error redaction and Next caching              |
| Operations   | `scripts/convex/`                                            | Explicit targets, dry-run plans, usage admission and confirmed publication       |

## Source scope

Actions use the canonical NFLverse release paths used by nflreadpy: team metadata, player identities, yearly rosters and schedules; from 1999 onward, canonical weekly player/team statistics and retained play-by-play. Required missing assets or changed schemas fail the refresh. This supports selected Parquet assets, not every upstream dataset or format.

Downloads, metadata, rows and decoded expansion have explicit limits. Assets are fetched sequentially and decoded in bounded windows. The action releases input and expanded projection graphs as it packs native content. Source bytes are not persisted. Source URLs, retrieval times, row counts and license labels remain in season metadata.

## Incremental native snapshots

`footballContent` holds a validated union of native player, team, game, numeric-statistic, play-chunk, directory, search-posting, alias and manifest records. It is not a JSON-string archive or file store. Labels and display values are reconstructed from a versioned metric catalog rather than stored per metric per observation.

1. Build and validate the entire season plan before publication. Hash semantic content with a projection version, excluding acquisition timestamps but preserving game dates and clocks.
2. Compare the active fingerprint. Identical content returns `noop` before inventory reads, control writes, domain writes or cleanup scheduling. A no-op still downloads/models upstream data and reads status.
3. Read a bounded manifest inventory for changed snapshots. Reuse unchanged hashes; journal only new and retired content. Stable ID shards localize changes rather than shifting every page.
4. Admit estimated season/global peak storage and writes before acquiring a per-season lease. Compare the expected active generation to prevent stale plans from winning. Concurrent refreshes of the same season are rejected.
5. Validate topologically ordered batches, hashes, byte/reference limits and replay identity. Atomic activation changes only that season's pointer after exact planned counts are satisfied.
6. Failure leaves the previous snapshot readable. Bounded scheduled cleanup checks the current manifest before removing retired/failed content. Shared active hashes survive; pending leases fence cleanup. A watchdog fails abandoned runs. Retired snapshots are not permanent rollback history.

The schema preserves existing control metadata but does not reinterpret older domain generations. Migrating a populated older schema requires a separate plan.

## Budgets and retention

The operator defaults to a dry run. Publishing requires explicit deployment confirmations, an admitted plan and fresh, complete usage counters. Missing, stale, partial or mismatched telemetry fails closed. Monthly usage is measured in decimal GB; operator storage options use MiB. Planning estimates include native/control/index overhead but are not Convex billing measurements.

The installed usage API is deployment-scoped. Team-level admission therefore fails closed unless an operator explicitly acknowledges that narrower scope and supplies a monthly ceiling after independently checking shared team usage. An invocation retains reservations between sequential seasons to account for telemetry lag. This is a safety heuristic, not a guarantee against concurrent jobs or visitor traffic. See [operations](scripts/CONVEX.md).

By default, detailed plays are retained for the current NFL season and two completed seasons. Older refreshes skip the play asset but preserve the remaining modeled statistics. Retention changes take effect when a season is explicitly refreshed; they do not silently prune existing seasons. Full-history storage is not promised within Free. Source archives and images are never mirrored into Convex storage.

## Football semantics

- Canonical weekly observations drive totals. Player team stints retain their own production; team statistics use source team totals, not sums of player statistics. Anonymous `player_id=0` rows remain private unattributed statistics, excluded from player totals; team attribution is never guessed.
- REG, POST and PRE scopes remain separate. Missing values remain `null`; observed zero remains zero. Roster membership does not imply a recorded appearance.
- Rates use underlying inputs, not sums or averages of rates. Per-game denominators count recorded appearances, including those without a value for the requested statistic.
- Native player/game IDs and unambiguous source aliases resolve to the same profiles. ID-less roster observations receive season-scoped IDs derived from selected records and duplicate occurrence, not official IDs or cross-season links. Names never merge identities. Season fallback is disclosed; explicit question years do not silently change.
- NGS/PFR enrichment, snap counts, draft and combine data are not ingested. Recognized wording does not imply available metrics.
- Named career questions use active seasons only; unnamed career leaderboards are unsupported. Historical coverage can be incomplete.

## Reading and freshness

Queries use bounded indexed content lookups and compact search postings rather than full-season player reads. Over-broad questions fail with guidance. Leaderboards preserve ties and exclude missing values. Refresh/storage functions remain internal.

Game profiles include only the first play page. Subsequent pages contain at most 50 plays and use signed cursors bound to the game and published snapshot. Invalid/stale cursors cannot cross games or snapshots. The UI can restart stale pagination, discloses unavailable retained detail and labels scoring from loaded plays as partial. Play-page responses are not persistently cached.

Next Cache Components validate and normalize inputs before caching. Current/latest views revalidate after five minutes and expire after 15; explicit historical views revalidate daily and expire after seven days. Missing/error results do not become successful cached entries. Successful HTTP reads use corresponding bounded cache headers. Cache state is never authoritative.

Authenticated `POST /api/nfl/revalidate?season=2025` expires that season plus latest/catalog/cross-season aggregates, not every historical-season tag. `?all=true` is an explicit emergency global flush. Refresh does not invoke invalidation automatically. Images use bounded thumbnail variants, one quality/format, lazy loading and the existing 24-hour minimum TTL.

Automatic ingestion remains paused: `convex/crons.ts` registers no jobs. Website requests never run ingestion, so Vercel request duration and payload limits are not used as backfill infrastructure. Git pushes deploy the website; Convex code deployment and data publication are separate operator actions.
