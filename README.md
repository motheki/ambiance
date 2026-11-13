# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, Convex, shadcn/ui and Recharts.

## Explore

- Search players by name, season, team and position.
- Browse player histories, team schedules, game statistics and play-by-play where available.
- Ask bounded statistical questions, including season leaders, named-player comparisons and recorded career totals.
- Inspect source attribution and coverage at `/sources` and interpretation at `/methodology`.

Missing statistics remain unknown, not zero. Regular season and postseason stay separate. Career results describe only the seasons available in the selected deployment; unnamed career leaderboards are unsupported. NGS/PFR enrichment, snap counts, draft and combine data are not yet ingested.

## Data flow

Convex actions download public NFLverse Parquet using the same canonical source paths as nflreadpy. They decode selected columns in action memory, validate the football model and write native documents into a new generation for one season. Atomic activation replaces only that season; other seasons remain available. Public requests read Convex and never acquire source datasets.

The daily Convex cron runs at **10:17 UTC**, refreshing the current football season (the previous calendar year during January and February). Historical seasons require explicit refreshes. Scores are snapshots, not live updates. Only the selected source families are supported; upstream availability and coverage vary by season.

See [ARCHITECTURE.md](ARCHITECTURE.md) for the data contract and [scripts/CONVEX.md](scripts/CONVEX.md) for operations.

## Development

Use Node 22.13 or newer and Bun:

```sh
bun install --frozen-lockfile
cp -n .env.example .env.local
bun run dev
```

Set `NEXT_PUBLIC_CONVEX_URL` in `.env.local` to the intended deployment. App reads need no admin key. Keep `CONVEX_DEPLOY_KEY` private and outside `NEXT_PUBLIC_*` variables.

These changes have not been deployed or used to refresh a live deployment. After deploying the backend, refresh every desired season explicitly. Existing stored blobs are neither automatically migrated nor deleted. New deployments need their own season data.

## Verification

```sh
bun run lint
bun run typecheck
bun test
bun run test:convex
bun run build
```

Bun covers the app and route contracts; Vitest covers native Convex behavior. Both suites use offline synthetic data, not live deployments. See [the test guide](__tests__/README.md).
