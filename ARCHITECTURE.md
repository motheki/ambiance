# Data and application contract

Convex owns source acquisition, modeling, persistence and football queries. Next.js serves cached projections; browser components receive only the data needed for display.

## Boundaries

| Layer        | Implementation                                    | Responsibility                                                                             |
| ------------ | ------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Acquisition  | `convex/nflverse/source.ts`                       | Credential-free public Parquet downloads and selected-column decoding in action memory     |
| Modeling     | `convex/nflverse/model.ts` and its helpers        | One-season identities, weekly facts, statistics, coverage and source receipts              |
| Refresh      | `convex/nflverse/refresh.ts`, `refresh-runner.ts` | Fetch, validate the complete plan, write bounded batches and request activation            |
| Persistence  | `convex/nflverse/storage.ts`, `convex/schema.ts`  | Validated native documents, per-season generation pointers and inactive-generation cleanup |
| Reads        | `convex/read.ts`, `football.ts`, `questions.ts`   | Indexed active-generation reads, bounded projections and deterministic questions           |
| Web boundary | `src/lib/convex-store.ts`, `nfl-server.ts`        | Public Convex queries, argument validation, error redaction and Next caching               |

## Source scope

The action uses the canonical NFLverse release paths used by nflreadpy: team metadata, player identities, yearly rosters and schedules; from 1999 onward it also requests canonical weekly player/team statistics and play-by-play. It supports these selected Parquet assets, not every upstream dataset or format. Required missing assets or changed schemas fail the refresh.

Files are fetched and decoded sequentially. Downloads, metadata, rows and selected-column expansion have explicit limits. Source bytes are not persisted: native domain documents retain the modeled values, with source URLs, retrieval times, row counts and license labels in season metadata. The generation fingerprint describes selected inputs, not an independently verified upstream file checksum.

## Per-season generations

1. `begin` creates a pending generation without changing the season's active pointer. A newer request supersedes an older pending request for the same season.
2. The runner validates the complete projection and expected row counts before writing domain records. Batches have row/byte limits, ordered sequence numbers and hashes; duplicate keys or changed retries are rejected.
3. `activate` verifies exact counts and source freshness, then changes that season's pointer atomically. No other season is replaced. A range refresh is sequential, not one transaction across all years.
4. Failure before activation leaves the previous active generation readable. Failed and retired native rows are cleaned up in bounded scheduled mutations; active and pending generations cannot be cleaned. A 15-minute watchdog fails abandoned runs.

Documents include players, player details, teams, rosters, games, appearances, team game statistics, plays, question observations, career inputs and unambiguous aliases. Partial generations are never public.

## Football semantics

- Canonical weekly observations drive totals. Player team stints retain their own production; team statistics use source team totals, not sums of player statistics. Explicit anonymous `player_id=0` rows are retained privately as unattributed statistics and excluded from player totals; team attribution is never guessed. Operator status reports these counts.
- REG, POST and PRE scopes remain separate. Missing values remain `null`; observed zero remains zero. Roster membership alone does not imply a recorded game appearance.
- Rates use their underlying inputs, not sums or averages of season rates. Per-game denominators count recorded appearances, including those without a value for the requested statistic.
- Native player/game IDs and unambiguous source aliases resolve to the same profiles. ID-less roster observations get local, season-scoped IDs derived from the complete selected record and duplicate occurrence; these are not official player IDs or cross-season identity links. Names alone never merge identities. Season fallback is disclosed; an explicit year in a question never silently changes.
- NGS/PFR enrichment, snap counts, draft and combine data are not yet ingested. Recognizing a question's wording does not mean its metric is available.
- Named career questions use active seasons only; unnamed career leaderboards are unsupported. Historical coverage can be incomplete.

## Reading and freshness

Queries use compound indexes and bounded row/byte budgets. Over-broad questions fail with guidance rather than scanning unlimited history. Season leaderboards preserve ties and exclude missing values. Public functions expose validated football results; refresh and storage operations are internal.

Next Cache Components use normalized arguments and the shared `football` tag. Ordinary views expire within 15 minutes, player search within five minutes and source metadata within one hour. Authenticated `POST /api/nfl/revalidate` expires the tag; activation does not call it automatically. Cache state is never authoritative.

The Convex cron runs daily at **10:17 UTC** for the current football season, using the previous calendar year through February. Historical refreshes and deployment prerequisites are in [the operator guide](scripts/CONVEX.md). Existing stored blobs are not automatically converted or removed.
