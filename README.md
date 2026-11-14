# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, Convex, shadcn/ui and Recharts.

## Explore

- Search players by name, season, team and position.
- Browse player histories, team schedules, game statistics and play-by-play where available.
- Ask statistical questions about season leaders, named-player comparisons and recorded career totals.
- Visit `/sources` for dataset coverage and `/methodology` for how to interpret the results.

Missing statistics mean unknown, not zero. Regular season and postseason stay separate. Career totals cover only the seasons available in the dataset. Scores are snapshots, not live updates.

## Development

Use Node.js 22.13 or newer and Bun. Install dependencies with `bun install --frozen-lockfile`. Before running `bun run dev`, configure a separate development backend using private local settings. No deployment is selected by the repository. Keep credentials in a secret manager or an ignored local environment file, never in source control or browser-exposed settings.

## Verification

```sh
bun run lint
bun run typecheck
bun test
bun run test:convex
bun run test:ui
```

The test suites use synthetic data and do not require production access. Use `bun run build` to check the frontend build against your development configuration.
