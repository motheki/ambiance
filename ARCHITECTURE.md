# Data and application contract

Convex owns source acquisition, modeling, persistence and football queries. Next.js serves cached projections; browser components receive only data needed for display.

## Boundaries

| Layer        | Implementation                                                      | Responsibility                                                          |
| ------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Acquisition  | `convex/nflverse/source.ts`                                         | Public Parquet, conditional headers, pinned revisions, bounded decoding |
| Modeling     | `convex/nflverse/model.ts` and helpers                              | Season identities, weekly facts, coverage and source receipts           |
| Planning     | `convex/nflverse/compact_projection.ts`, `convex/compact.ts`        | Compact facts, stable shards, logical hashes and manifests              |
| Encoding     | `convex/content_encoding.ts`, `content_codec.ts`, `player_bloom.ts` | Lossless native bytes, bounded validation, absent-player filtering      |
| Refresh      | `convex/nflverse/refresh.ts`, `refresh_runner.ts`, `checkpoint.ts`  | Shared manual/daily acquisition and atomic source checkpoints           |
| Persistence  | `convex/nflverse/storage.ts`, `convex/schema.ts`                    | Native content, pointers, leases, journals and bounded cleanup          |
| Reads        | `convex/read.ts`, `football.ts`, `questions.ts`                     | Indexed snapshots, bounded search/questions and signed play cursors     |
| Web boundary | `src/lib/convex-store.ts`, `nfl-server.ts`                          | Public queries, validation, error redaction and caching                 |
| Operations   | `scripts/convex/`                                                   | Explicit targets, dry runs, confirmed sequential/resumable imports      |

## Source scope

Actions acquire canonical NFLverse team metadata, players, yearly rosters and schedules; from 1999 onward they also acquire weekly player/team statistics and play-by-play. Pre-1999 coverage is roster/bio observations, not nonexistent weekly/game facts. This is selected Parquet ingestion, not every upstream dataset.

Downloads, metadata, rows and decoded expansion are bounded. Assets are fetched sequentially, selected columns decoded in windows and input graphs released during planning. Raw source bytes are not persisted. Source URLs, retrieval times, row counts and licenses remain in metadata.

## Incremental native snapshots

`footballContent` stores logical player, team, game, statistic, play-chunk, directory, search, alias and manifest records. Projection 3 groups player details into stable ID-sharded pages and stores DEFLATE payloads as native Convex `bytes` when smaller than plain values. It creates no file-storage blobs. Metric labels/display values are reconstructed rather than repeated per observation.

Plain projection-2 records remain readable. Packed records have exact binary accounting, a payload checksum, strict logical validation, bounded inflation and a SHA-256 identity check. Maximum decoded content stays below the native document envelope. A bounded Bloom filter skips absent players without loading unrelated detail pages; false positives only cause extra reads, never omitted records.

1. Probe source revisions before acquisition. A matching active checkpoint returns before downloads, decoding, inventory and application writes.
2. When a source changes, build and validate the complete season in memory. Semantic equality avoids domain writes; a source-only rewrite updates only its checkpoint.
3. Compare bounded manifest inventories. Reuse unchanged logical hashes; journal only new and retired content. Stable shards localize changes.
4. Acquire a per-season lease with expected active-generation and checkpoint fences. Concurrent/stale writers cannot supersede each other.
5. Validate topologically ordered batches, hashes, reference/byte bounds and replay identity. Recheck source revisions before staging and activation.
6. Atomically publish the season pointer and source checkpoint after exact planned counts are satisfied.
7. Failure leaves the old snapshot readable. Bounded cleanup checks the current manifest before deleting failed/retired records; shared active hashes survive. Pending leases fence cleanup and watchdogs fail abandoned runs. Retired snapshots are not permanent rollback history.

## Paid operation and operational bounds

There are no Free-tier storage/write ceilings, monthly-I/O admission, reservation gates, mandatory usage credentials or five-season import cap. Historical financial receipts remain schema-compatible but are not consulted or updated by refreshes. Planning size estimates remain observations, not billing measurements.

The operator defaults to dry-run, requires explicit target/production confirmations for writes and processes one season at a time. It does not duplicate acquisition by planning before every write. Progress files are informational; successful backend checkpoints govern resume. Errors remain visible and any failed season produces a nonzero exit.

All available play history is retained by default. Explicit retention changes take effect only when the affected season is refreshed; there is no automatic age-based pruning. Document, transaction, source-decoding, query-read, action-time and memory safeguards remain because paid billing does not remove platform limits.

## Football semantics

- Weekly observations drive totals. Team production comes from team sources, not sums of player statistics. Player team stints retain their own production.
- Missing/invalid player IDs, `Team`/sentinel observations and missing-team rows retain all modeled metrics privately with original source identity, dataset, ordinal and explicit reasons. They do not become fabricated players or guessed team attributions. Unattributed player/team counts remain separate.
- REG, POST and PRE stay separate. Missing values remain null; observed zero stays zero. Rosters do not imply appearances.
- Rates use underlying inputs, not sums/averages of rates. Per-game denominators count recorded appearances, including missing requested values.
- Native IDs and unambiguous aliases identify profiles. ID-less roster records and historical team codes receive season-scoped identities, never invented cross-season links. Names do not merge identities.
- NGS/PFR enrichment, snap counts, draft and combine data are outside ingestion scope. Named career questions describe active source coverage; unnamed career leaderboards remain unsupported.

## Reading and freshness

Queries use indexed season selection and lightweight season choices. Genuine career/history queries span snapshots; Bloom filters avoid decoding irrelevant player pages. Name lookup intersects leading/trailing substring postings before loading name pages, and question discovery uses those verified records without hydrating full player details or team directories. Compact postings bound search; over-broad queries fail with guidance. Public endpoints are reads only; ingestion/cleanup remain internal.

Game profiles include one play page. Later pages contain at most 50 plays and use signed cursors bound to game and snapshot. Invalid/stale cursors cannot cross snapshots; the UI can restart pagination. Loaded-play scoring is labeled partial. Play pages are not persistently cached.

Next Cache Components normalize inputs before caching. Current/latest views revalidate after five minutes and expire after 15; explicit historical views revalidate daily and expire after seven days. Errors/missing results are not successful cache entries. Authenticated `POST /api/nfl/revalidate?season=YYYY` invalidates that season and shared catalogs; `?all=true` flushes after a full backfill. Refresh does not invoke website invalidation automatically. Images retain bounded variants and lazy loading.

`convex/crons.ts` schedules the current-season check at 12:00 UTC. `NFLVERSE_DAILY_POLICY` enables it on the exact target; a missing/disabled policy is inert. Strong ETags, stable resource identities, versions and retention bind checkpoints to successful publication. Changed selected assets require a full in-memory rebuild because there is no raw-input cache; only changed records are written, including corrections/deletions. Historical corrections are explicitly targeted, not scanned daily.

Website requests never ingest data. Vercel request limits are not backfill infrastructure; its build is frontend-only. See [operations](scripts/CONVEX.md) for commands, measured examples and verification requirements.
