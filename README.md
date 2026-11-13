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

Game plays load in pages of at most 50. Detailed plays are retained for the current NFL season and two completed seasons by default; older seasons retain their other modeled statistics. Historical views use longer caches, with season-specific invalidation. Storage and monthly I/O admission checks bound operator imports; estimates are not billed usage or a guarantee of staying free.

Automatic refresh remains **paused**. Authorized operators explicitly plan and admit each import before publishing; the default CLI mode is read-only. Scores are snapshots, not live updates. Only the selected source families are supported; upstream availability and coverage vary by season. Full historical population is not promised within the free tier.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data contract and [scripts/CONVEX.md](scripts/CONVEX.md) for operations.

## Development

Use Node 22.13 or newer and Bun:

```sh
bun install --frozen-lockfile
cp -n .env.example .env.local
bun run dev
```

The default backend is **production `example-deployment-1`** in the `ambiance/ambiance` team/project. `.env.example` points the app and CLI at that deployment. App reads need no admin key. Keep `CONVEX_DEPLOY_KEY` private and outside `NEXT_PUBLIC_*` variables. Select a separate dev deployment before experimenting with backend writes.

The compact production backend was deployed and **2026** populated in the verified 2026-11-13 pilot. Historical population remains paused. Deploy backend changes before publishing their frontend callers. Check current population and refresh failures with the status commands in [Convex operations](scripts/CONVEX.md); deployment alone does not populate data. Existing stored blobs are neither automatically migrated nor deleted. The compact schema requires an empty domain-data target or a separately planned migration; new deployments need their own season data.

## Verification

```sh
bun run lint
bun run typecheck
bun test
bun run test:convex
bun run build
```

Bun covers the app and route contracts; Vitest covers native Convex behavior. Both suites use offline synthetic data, not live deployments. See [the test guide](__tests__/README.md).
