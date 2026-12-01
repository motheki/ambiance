# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, Convex, shadcn/ui and Recharts.

## Explore

- Search players by name, season, team and position.
- Browse player histories, team schedules, game statistics and play-by-play where available.
- Ask statistical questions about season leaders, named-player comparisons and recorded career totals.
- See in-game win probability and pre-game betting lines on NFL and college game pages.
- Browse college recruiting classes and top prospects at `/college/recruiting`.
- Visit `/sources` for attribution and `/methodology` for how to interpret the results.

Data is acquired through [sportsdataverse](https://github.com/sportsdataverse/sportsdataverse-js): ESPN for season team identity from 1970, results and box scores for 1993–1998, and current-season final scores; NFLverse releases for rosters from 1920 and schedules, weekly statistics and play-by-play from 1999. `/sources#coverage` lists what each era holds. Run `bun run data:gaps` to re-measure ESPN's historical record against those checks.

College football lives under `/college`, also acquired through sportsdataverse and kept in its own Convex tables (`convex/cfb/`): the AP Top 25 and conference standings (FBS, with FCS records listed separately), team profiles with schedules and rosters, player profiles with percentile charts against same-position peers, and national stat leaders. Player statistics are ESPN box scores for FBS programs from 2004; schedules and membership come from cfbfastR / CollegeFootballData release data. Import or refresh seasons with `bun run data:cfb -- --deployment <name> --from <year> [--to <year>]` (a dry run unless `--write` is confirmed); a scheduled check then keeps the current season fresh.

Game insights (win probability and betting lines) are read from ESPN on demand by `convex/insights/` and cached per game: settled games for 30 days, upcoming and live games for minutes. Recruiting classes come from On3 (`convex/cfb/recruiting.ts`): a scheduled check refreshes the current and just-signed classes; import others with `npx convex run cfb/recruiting:refresh '{"years":[2025]}'`. The public `/sources` page names publishers only; keep acquisition details out of user-facing pages and API responses.

Upstream checks run on one hourly tick (`convex/cadence.ts`) that starts only what is due. The NFL source is checked hourly while a game of the published schedule is being played, every six hours for the rest of the season and once a day out of season. College football is checked daily from August through January and weekly otherwise, and first asks whether any release file or the poll changed before downloading a season. Recruiting is checked daily around the signing periods and twice a week otherwise.

Documents that are only ever read whole (college box scores, overviews and leaders, NFL leaderboards, recruiting classes, stored game insights) rest as deflated JSON (`convex/pack.ts`), a fifth to an eighth of their size. NFL readers find the latest season and the season list in one catalog document that publication keeps, not in every season's control document.

Missing statistics mean unknown, not zero. Regular season and postseason stay separate. Career totals cover only the seasons available in the dataset. Scores are snapshots refreshed hourly while games are played, not a live feed.

## Development

Use Node.js 22.13 or newer and Bun. Install dependencies with `bun install --frozen-lockfile`. Before running `bun run dev`, configure a separate development backend using private local settings. No deployment is selected by the repository. Keep credentials in a secret manager or an ignored local environment file, never in source control or browser-exposed settings.

The repository holds no deployment name, account or key. Each value is set where it is used:

| Setting                  | Where it is set                                                       | Used for                                                                                                     |
| ------------------------ | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_CONVEX_URL` | Website host's environment settings, and `.env.local` for development | The backend the server reads from. Only modules marked `server-only` read it, so it is not sent to browsers. |
| `CRON_SECRET`            | Website host's environment settings, stored as a secret               | Authorizes the operator-only cache invalidation route.                                                       |
| `CONVEX_DEPLOY_KEY`      | The operator's shell only                                             | Optional for the `data:*` commands, which otherwise use the saved CLI login. The website does not need it.   |
| `NFLVERSE_DAILY_POLICY`  | The backend's own environment settings                                | Turns the scheduled NFL source check on.                                                                     |

`bun test` fails if a tracked file names a real deployment, a hosting account or a local machine, or if a browser module reads one of these settings (`__tests__/unit/repo-secrets.test.ts`). Use names that start with `synthetic-` in tests.

## Verification

```sh
bun run lint
bun run typecheck
bun test
bun run test:convex
bun run test:ui
```

The test suites use synthetic data and do not require production access. Use `bun run build` to check the frontend build against your development configuration.
