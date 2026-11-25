# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, Convex, shadcn/ui and Recharts.

## Explore

- Search players by name, season, team and position.
- Browse player histories, team schedules, game statistics and play-by-play where available.
- Ask statistical questions about season leaders, named-player comparisons and recorded career totals.
- Visit `/sources` for dataset coverage and `/methodology` for how to interpret the results.

Data is acquired through [sportsdataverse](https://github.com/sportsdataverse/sportsdataverse-js): ESPN for season team identity from 1970, results and box scores for 1993–1998, and current-season final scores; NFLverse releases for rosters from 1920 and schedules, weekly statistics and play-by-play from 1999. `/sources#coverage` lists what each era holds. Run `bun run data:gaps` to re-measure ESPN's historical record against those checks.

College football lives under `/college`, also acquired through sportsdataverse and kept in its own Convex tables (`convex/cfb/`): the AP Top 25 and conference standings (FBS, with FCS records listed separately), team profiles with schedules and rosters, player profiles with percentile charts against same-position peers, and national stat leaders. Player statistics are ESPN box scores for FBS programs from 2004; schedules and membership come from cfbfastR / CollegeFootballData release data. Import or refresh seasons with `bun run data:cfb -- --deployment <name> --from <year> [--to <year>]` (a dry run unless `--write` is confirmed); a daily job then keeps the current season fresh.

Missing statistics mean unknown, not zero. Regular season and postseason stay separate. Career totals cover only the seasons available in the dataset. Scores are snapshots refreshed hourly, not a live feed.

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
