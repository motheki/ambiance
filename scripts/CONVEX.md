# Convex operations

Convex downloads public NFLverse Parquet directly, models each season in action memory and stores content-addressed native records. No intermediary database, source archive or file-storage mirror is involved.

## Target and deployment

The default is **production `example-deployment-1`**, team/project `ambiance/ambiance`:

- API: https://example-deployment-1.convex.cloud
- HTTP actions: https://example-deployment-1.convex.site
- Dashboard: https://dashboard.convex.dev/d/example-deployment-1

`.env.example` selects this target. Inspect and announce the exact deployment before writes; select a different dev deployment for experiments. The paid-plan migration and historical backfill were explicitly authorized by the owner. Deployment alone does not populate data.

```sh
bunx convex deploy --yes --env-file .env.local --typecheck enable
```

Vercel project `ambiance` builds the website only: `vercel.json` runs `bun run build`. Do not wrap that build in `convex deploy`; hosted integration keys can select a different backend. Deploy compatible backend code before frontend callers.

## Verified production state (2026-11-13)

All **107 seasons, 1920–2026**, are active. Exhaustive status checks found no pending writers, no unresolved newer runs and completed cleanup for every active snapshot. Representative datasets, historical game/play pagination, player/team histories and named career/season questions passed against production.

The initial range recorded five failures: the former 4,000-player cap blocked 1987, and source-revision checks aborted 1999, 2008, 2009 and 2022. After fixing the cap and diagnosing the revision races, all five targeted retries published successfully. A production career-query timeout was also fixed using existing substring postings, without rewriting history or raising limits.

Daily checks are enabled. The final check reused all 3,300 current-season objects and updated only the source checkpoint; the following check returned `upstream_unchanged`. The linked Vercel project's Data cache was purged after verification. These are dated observations, not guarantees about future upstream availability.

## Paid operation, without financial gates

The former 350 MB global storage ceiling, per-season/write ceilings, monthly I/O admission, reservation ledger enforcement and five-season CLI cap have been removed. There is no mandatory usage credential or billing API call on the refresh path. The old ledger and receipt fields remain readable for schema compatibility; they no longer authorize or block refreshes.

Usage can incur paid charges. Size estimates remain observational, conservative planning units—not measured billing. Operational safeguards remain: bounded downloads/decoding, native documents, batches, references, action duration, query reads, hashes, leases, source revisions, replay checks, and reference-aware cleanup. Removing financial restrictions does not remove Convex platform limits or data-integrity checks.

Use a private deployment-matching `CONVEX_DEPLOY_KEY` or an authorized saved Convex CLI login for manual operations. Credentials are selected by exact deployment name/URL, never printed, and never placed in public variables. `NFLVERSE_USAGE_DEPLOY_KEY` is obsolete and is not needed by the backend.

## Planning, publishing and resuming

Dry-run is the default. It can consume source bandwidth and compute, but performs no publication:

```sh
bun run data:refresh --deployment example-deployment-1 --from 2026 --dry-run
bun run data:refresh --deployment example-deployment-1 --from 1920 --to 2026 --status
```

A confirmed write acquires each season once; it does not run a duplicate plan/download before publication:

```sh
bun run data:refresh --deployment example-deployment-1 --from 1920 --to 2026 \
  --write --confirm-deployment example-deployment-1 \
  --confirm-production-write example-deployment-1 \
  --continue-on-error --progress-file .tmp/history-progress.json
```

Seasons run sequentially. Progress files are informational and contain no credentials. Resume by rerunning the same explicit range: successful source checkpoints, not local receipts, determine whether acquisition is needed. Unchanged sources return `noop` before downloads or application writes. `--continue-on-error` records failed seasons and proceeds to the next; any failure still causes a nonzero exit. There are no automatic same-failure retries. Diagnose source replacement, transport or validation failures before retrying an affected season.

The server rejects concurrent pending writers for the same season. Failed staging leaves the old snapshot active and schedules bounded cleanup. Status output is sanitized; it never prints cursor-signing secrets or raw backend errors.

All available play history is retained by default. An explicitly supplied retention policy can narrow it, but there is no five-year maximum or automatic age-based pruning. A retention change affects only seasons explicitly refreshed.

## Source coverage and historical correctness

- Rosters/bios are available from 1920. Pre-1999 seasons do not acquire nonexistent weekly-statistic or play assets, and game/statistic coverage remains explicitly unavailable.
- Schedules, weekly player/team statistics and play-by-play use canonical selected sources from 1999 onward. This is not ingestion of every NFLverse dataset; NGS/PFR enrichment, snap counts, draft and combine data remain outside scope.
- Missing values stay null, observed zero stays zero, and REG/POST/PRE remain separate.
- Missing/invalid player IDs, `Team` observations, sentinel IDs and missing-team observations are preserved privately with source dataset, row ordinal, original identity fields, reasons and all modeled metrics. They are not fabricated player identities or guessed team assignments. Player/team unattributed counts remain separate.
- Historical roster teams use season-scoped source-code identities; modern franchise aliases cannot silently merge unrelated old teams. Roster-local player IDs never claim cross-season identity.
- The old 4,000-player estimate is removed: 1987 contains 4,426 modeled roster/directory identities. The player-array guard now follows Convex's 8,192-value limit; it rejects oversized input rather than truncating or merging people.

Read-only validation passed every 1999–2026 season with plays: 485,693 player rows, 14,805 team rows and 1,303,629 non-deleted plays, including 585 unattributed observations. This source validation is not itself proof of production population; inspect live status.

## Native storage format

Projection 3 groups player details by stable ID shards and compresses record payloads into native Convex `bytes` only when that saves space. Small records stay plain. No `_storage` files are created. Logical SHA-256 hashes, payload checksums, strict decoded validators and bounded inflation protect integrity. Plain projection-2 records remain readable during atomic per-season replacement; old deletion accounting is preserved.

Measured conservative estimates for the same facts were 8.58 → 3.87 MB for 1920 and 95.79 → 19.18 MB for 2023 (about 55% and 80% savings). These are sample estimates, not billed storage or a claim of global optimality. A bounded Bloom membership filter avoids loading player-detail pages for absent players across history. Season-specific queries use indexed selection rather than loading every generation's metadata.

The 2025 full-play local profile is checked against 448 MiB RSS, leaving 64 MiB below the 512 MiB runtime ceiling. Successful local profiles do not measure deployed peak memory.

## Daily refresh: new information only

`convex/crons.ts` schedules `nflverse/refresh:daily` at **12:00 UTC** for the current NFL season. Configure its private deployment environment:

```json
{ "enabled": true, "deployment": "example-deployment-1" }
```

Store that value as `NFLVERSE_DAILY_POLICY` on the explicit target. Set `{"enabled":false}` to pause. The backend requires no usage/admin secret for daily acquisition. Never place deployment credentials in a URL or public variable.

Both manual and scheduled refreshes use the same source-revision path:

1. Probe canonical assets using bounded, credential-free HEAD/conditional requests.
2. Compare strong ETags, stable resource identities, acquisition/projection versions and retention with the active snapshot checkpoint.
3. If unchanged, return before downloads, decoding, inventory, mutations or cleanup.
4. If any selected source changes, rebuild the season in memory. No raw-source cache is retained, so this is not row-level source acquisition.
5. Reuse unchanged logical records; publish only changes, including corrections/deletions. A semantically identical source rewrite only updates its checkpoint.
6. Reverify pinned source revisions before staging and before atomic activation. If a source moves mid-run, preserve the prior snapshot rather than publish mixed revisions.

Daily refresh does not scan all historical seasons. Historical corrections are explicitly targeted with the operator. Checkpoint state is tied to successful publication, not to an unsuccessful check's timestamp.

## Website freshness and verification

Next caches current/latest data briefly and historical views longer. After a historical import, invalidate the affected season with authenticated `POST /api/nfl/revalidate?season=YYYY`, or use `?all=true` once after a full backfill. Refresh does not invoke website invalidation automatically. Never expose the revalidation credential. An authorized Vercel operator can instead use `vercel cache purge --type data --yes` after verifying the linked project/team; this does not require exporting sensitive production environment values.

```sh
bun test
bun run test:convex
node_modules/.bin/tsc --noEmit -p convex/tsconfig.json
bun run typecheck
bun run lint
```

Before calling a backfill complete, check the active season range, pending/cleanup state, representative old and modern public queries, historical plays, cross-season profiles, and a repeated current-season daily result of `upstream_unchanged`. Report any failed or unattempted season rather than treating partial population as success.
