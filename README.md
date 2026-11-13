# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, Convex, shadcn/ui and Recharts.

## Explore

- Search players by name, season, team and position.
- Browse player histories, team schedules, game statistics and play-by-play where available.
- Ask bounded statistical questions, including season leaders, named-player comparisons and recorded career totals.
- Inspect source attribution and coverage at `/sources` and interpretation at `/methodology`.

Missing statistics remain unknown, not zero. Regular season and postseason stay separate. Career results describe only the seasons available in the selected deployment; unnamed career leaderboards are unsupported. NGS/PFR enrichment, snap counts, draft and combine data are not yet ingested.

## Data flow

Convex actions download public NFLverse Parquet using the same canonical source paths as nflreadpy. They decode selected columns in bounded windows, validate the football model and build compact native documents. Stable content hashes skip unchanged publications and reuse unchanged records; only changed records and small manifests are written. Atomic publication changes one season at a time. There are no source archives or intermediate databases, and public requests never acquire source datasets.

Game plays load in pages of at most 50; all available play history is retained by default. Native byte compression and stable player-detail shards reduce storage while preserving every modeled fact. Historical views use longer caches, with season-specific invalidation. Free-tier storage/monthly-I/O gates are removed; platform, memory and data-integrity safeguards remain. Estimates are not billed usage.

A current-season source check runs at **12:00 UTC daily** when its private policy is enabled. Strong upstream validators skip unchanged downloads, decoding and application writes; changed sources are rebuilt in memory and only changed records are published. Manual backfills use the same checkpoints and resume safely. Ambiguous historical observations are retained without fabricated attribution. The operator defaults to read-only planning; confirmed imports run sequentially without financial or season-count caps. Scores are snapshots, not live updates.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data contract and [scripts/CONVEX.md](scripts/CONVEX.md) for operations.

## Development

Use Node 22.13 or newer and Bun:

```sh
bun install --frozen-lockfile
cp -n .env.example .env.local
bun run dev
```

The default backend is **production `example-deployment-1`** in the `ambiance/ambiance` team/project. `.env.example` points the app and CLI at that deployment. App reads need no admin key. Keep `CONVEX_DEPLOY_KEY` private and outside `NEXT_PUBLIC_*` variables. Select a separate dev deployment before experimenting with backend writes.

Production backfill of **1920–2026 (107 seasons)** was verified on 2026-11-13. Source coverage begins with rosters/bios in 1920 and selected game/statistic/play datasets in 1999. Check current population and failures with the status commands in [Convex operations](scripts/CONVEX.md); deployment alone does not populate data. Projection-3 readers support the existing plain projection-2 snapshots during atomic per-season replacement. Deploy backend changes before publishing frontend callers.

## Verification

```sh
bun run lint
bun run typecheck
bun test
bun run test:convex
bun run build
```

Bun covers the app and route contracts; Vitest covers native Convex behavior. Both suites use offline synthetic data, not live deployments. See [the test guide](__tests__/README.md).
