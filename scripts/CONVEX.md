# Convex operations

Convex fetches public NFLverse Parquet directly, models it in action memory and stores compact native records. Public queries read atomic per-season snapshots. Unchanged content skips publication; changed snapshots reuse unchanged records. See [architecture](../ARCHITECTURE.md).

## Target and deployment

The default is **production `example-deployment-1`**, team/project `ambiance/ambiance`:

- API/database: `https://example-deployment-1.convex.cloud`
- HTTP actions: `https://example-deployment-1.convex.site`
- Dashboard: https://dashboard.convex.dev/d/example-deployment-1

`.env.example` selects this target. Do not run `convex dev` against that production configuration. The CLI does not support production `deployment select`; select explicit targets for operations. Production changes require separate approval. For an approved backend deployment:

```sh
bunx convex deploy --env-file .env.local --typecheck enable
```

Verify the announced project/reference and URL before accepting. Deploying code does not populate data. The compact schema assumes no active older domain generation; a populated older deployment needs a separate migration. Existing stored blobs are neither read, migrated nor deleted automatically.

Vercel project `ambiance` deploys production from GitHub `master`. Production and Preview public Convex URLs point to the target above; preview app reads are read-only. `vercel.json` explicitly runs `bun run build`, not backend deployment or ingestion. Do not wrap the website build in `convex deploy`: an old integration key can override the public URLs and target a different database. Keep credentials out of public variables and commits. Different backend code must be deployed before its frontend callers.

## Verified pilot

On 2026-11-13, the compact backend was deployed and season **2026** published on this target: 6,266 content objects, 18,711,117 serialized JSON bytes, 165 publication batches, 272 scheduled games and 32 teams. Planning plus publication completed in about 139 seconds. Cleanup finished; an immediate read-only recheck returned `noop`, with every object reused and zero planned write bytes.

The approved pilot used 128 MiB season / 110 MiB write ceilings, an 800 MB monthly I/O ceiling, a 2× multiplier and explicit deployment-only acknowledgement. Admission reserved 765,873,935 monthly bytes against that ceiling. After publication, the deployment reported approximately 0.388 GB monthly database I/O, including the earlier failed trial. Counters can lag; this is neither team-wide usage nor a promise of future headroom. Estimated retained storage was 100,227,969 bytes, not measured billed storage.

Only 2026 was populated. Daily ingestion and historical backfill remain paused. Local read-only 2025 profiling passed at 388.125 MiB RSS; successful deployed publication proves this pilot completed, not that every source season will fit. Always inspect fresh status and usage before another import.

## Authentication

Use a private deployment-matching `CONVEX_DEPLOY_KEY` or an authorized saved Convex CLI login. Saved-login authorization selects by the exact deployment name and checks the returned name and URL; no fixed account slugs select credentials. The operator prints the target, never credentials. It reads shell credentials, not `.env.local` automatically.

## Plan before publishing

Replace `NAME` with the exact deployment name:

```sh
# Offline option reference; no authentication:
bun run data:refresh --help

# Read-only accounting/status, without fetching upstream data:
bun run data:refresh --deployment NAME --from 2025 --status

# Default mode: fetch/model a plan, without publication:
bun run data:refresh --deployment NAME --from 2025 --dry-run

# Plan plus fresh usage admission; still no writes:
bun run data:refresh --deployment NAME --from 2025 --budget-check
```

Dry runs still consume action compute and database reads. Output distinguishes `planned`, `noop` and `published`, with estimated object counts, reuse, storage peaks and write bytes. Estimates are not billed storage or I/O. A rejected plan never starts publication.

`--from` is required; `--to` defaults to it. An explicit range is limited to five sequential seasons and stops at the first rejection/failure. Never infer authorization for a full historical backfill from a successful pilot.

## Admission and confirmed writes

| Control                         | Default and behavior                                                                          |
| ------------------------------- | --------------------------------------------------------------------------------------------- |
| `--season-budget-mib`           | 96 MiB estimated season peak; explicit increases bounded by backend limits                    |
| `--global-budget-mib`           | 350,000,000 bytes across retained content/reservations; cannot raise above backend Free guard |
| `--write-budget-mib`            | 64 MiB write reservation; increasing it also increases monthly I/O reservation                |
| `--monthly-io-budget-mb`        | 700 decimal MB; hard maximum 900 MB, not a plan allowance                                     |
| `--io-multiplier`               | 4 by default; explicit 2 allowed, neither is a measured billing bound                         |
| `--io-reserve-mb`               | At least 16 MB additional read/telemetry-lag margin                                           |
| `--retention-current-season`    | Current NFL season; previous calendar year during January/February                            |
| `--retention-completed-seasons` | Two completed seasons of detailed plays, selectable 0–5                                       |

The usage endpoint is **deployment-only**, while Free allowances are shared across a team. Admission fails closed by default. Independently inspect every relevant project/deployment, shared allowances, current usage, visitor traffic and other jobs. Only then may an operator explicitly acknowledge the narrower guard and set a ceiling:

```sh
# Example only: perform independent team review and inspect the plan first.
bun run data:refresh --deployment NAME --from 2025 --write \
  --confirm-deployment NAME --confirm-production-write NAME \
  --monthly-io-budget-mb 700 --acknowledge-deployment-only-usage
```

The production confirmation is additionally required on production. It does not override rejected storage/usage plans. Complete, recent, same-target usage and limits must be available; partial counters have no bypass. The reserve covers the entire allowed write ceiling, inventory/read estimates and lag margin because publication fetches/replans rather than trusting a stale plan. Sequential imports retain reservations despite delayed metering. Serialize operators; the ledger does not coordinate separate processes.

These controls do not guarantee free usage, verify team totals or change billing limits/plans. Use the operator rather than calling the internal action directly: backend storage guards alone do not enforce monthly usage admission. A modern season may exceed the conservative operator defaults; inspect its plan rather than blindly raising them.

## Recovery and retention

- A season publishes atomically. Errors before activation preserve the previous active snapshot. Other seasons are unaffected.
- Overlapping same-season writes are rejected; stale plans cannot replace a newer active snapshot. Do not run concurrent imports.
- Bounded scheduled cleanup protects currently referenced content and fences against pending writes. It is not a permanent rollback archive. A watchdog fails abandoned runs after 15 minutes.
- Inspect status after a timeout/interruption before retrying. A server action may outlive the HTTP client. Resolve the cause; do not automatically repeat failed writes.
- Detailed plays outside the retention window are omitted on that season's next explicit refresh. Other modeled statistics remain. Existing seasons are not pruned automatically.
- The inspected 1999 weekly source contains nonzero records without team attribution. That season fails safely instead of inventing attribution. Upstream availability can change.

## Scheduling, cache and verification

Automatic ingestion remains paused; `convex/crons.ts` registers no jobs and there is no daily refresh action. Full-history population remains budget-dependent. Check live status instead of assuming a deployment has data.

After approved publication, authenticated `POST /api/nfl/revalidate?season=2025` expires the affected season plus dependent latest/catalog/career views. Use `Authorization: Bearer <CRON_SECRET>` privately. The route accepts no body; omitted season means current NFL season, and `?all=true` explicitly flushes all football caches. Ingestion does not invoke it automatically. Current views revalidate in five minutes; historical views revalidate daily. Play pages and errors use `no-store`.

Offline verification:

```sh
bun test
bun run test:convex
bun run typecheck
bun run lint
NEXT_BUILD_DIR=.next-production bun run build
```

Optional live public-source memory check (no credentials, all Convex calls mocked):

```sh
NFLVERSE_LIVE_PROFILE=1 bun run test:convex -- convex/nflverse/memory.test.ts
```

This fetch/model check does not prove deployed action memory, latency or billing. Production publication and populated UI verification are separate checks. NGS/PFR enrichment, snap counts, draft/combine data and unnamed career leaderboards remain unsupported.
