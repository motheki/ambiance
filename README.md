# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, Convex, shadcn/ui and Recharts.

## Explore

- Search players by name, season, team and position.
- Browse player histories, team schedules, game statistics and play-by-play where available.
- See the games still to come apart from the results, by week on the NFL and college games pages and on every team page.
- Follow the playoff brackets on the games pages: the NFL playoffs, the College Football Playoff and the FCS Championship.
- Ask statistical questions about season leaders, named-player comparisons and recorded career totals.
- See in-game win probability and pre-game betting lines on NFL and college game pages.
- Browse college recruiting classes and top prospects at `/college/recruiting`.
- Visit `/sources` for attribution and `/methodology` for how to interpret the results.

Data is acquired through [sportsdataverse](https://github.com/sportsdataverse/sportsdataverse-js): ESPN for season team identity from 1970, results and box scores for 1993–1998, and current-season final scores with the box score of each game that has just ended; NFLverse releases for rosters from 1920 and schedules, weekly statistics and play-by-play from 1999. `/sources#coverage` lists what each era holds. Every publisher's team code resolves through one registry (`src/lib/football/franchises.ts`), by season: the release files' codes, the league's own club codes in the 2002–2015 rosters, and ESPN's ids all name the same franchise, and a club before 1970 is named there because no source names it. A code the registry does not know in a season stays a team of that season alone. Rosters before the mid-1990s give a player a name and a birth date and no provider id; such a record is identified by that pair, so a player is one person in every season, and it takes the ids of the player directory's record for the same pair when there is exactly one. A name alone never joins two records. Run `bun run data:gaps` to re-measure ESPN's historical record against those checks.

College football lives under `/college`, also acquired through sportsdataverse and kept in its own Convex tables (`convex/cfb/`): the AP Top 25 and conference standings (FBS, with FCS records listed separately), team profiles with schedules and rosters, player profiles with percentile charts against same-position peers, and national stat leaders. Player statistics are ESPN box scores for FBS programs from 2004; schedules and membership come from cfbfastR / CollegeFootballData release data.

Box scores are published upstream in batches, so a finished game has a result before the release files have its statistics: hours for the NFL, up to a week for college football, where the box score files are rebuilt each Sunday and the schedule every day. Until the files catch up, a refresh reads that game's box score from its ESPN game summary, which ESPN fills in as the game is played. The college files are those same summaries flattened, so the rows and the game, team and athlete ids are identical (`convex/cfb/live_box.ts`); NFL athletes resolve through the ESPN id crosswalk every roster record already uses (`convex/sdv/espn.ts`). A game the files cover is never read from a summary, and the files replace the summary's lines when they arrive. The other providers sportsdataverse wraps were measured against the same games and are not used: NFL.com's statistics carry the league's own player ids but need a minted token and Fox Sports needs an API key, and this project's transport sends neither (`convex/sdv/client.ts`); CBS Sports addresses a game by a numeric id that none of its wrapped endpoints lists; the Yahoo scoreboard endpoint answers 404. Import or refresh seasons with `bun run data:cfb -- --deployment <name> --from <year> [--to <year>]` (a dry run unless `--write` is confirmed); a scheduled check then keeps the current season fresh.

Game insights (win probability and betting lines) are read from ESPN on demand by `convex/insights/` and cached per game: settled games for 30 days, upcoming and live games for minutes. Recruiting classes come from On3 (`convex/cfb/recruiting.ts`): a scheduled check refreshes the current and just-signed classes; import others with `npx convex run cfb/recruiting:refresh '{"years":[2025]}'`. The public `/sources` page names publishers only; keep acquisition details out of user-facing pages and API responses.

Upstream checks run on one hourly tick (`convex/cadence.ts`) that starts only what is due. The NFL source is checked hourly while a game of the published schedule is being played, every six hours for the rest of the season and once a day out of season. College football is checked daily from August through January and weekly otherwise, and first asks whether any release file or the poll changed before downloading a season; while a recent game is still waiting for its box score file it downloads regardless. Recruiting is checked daily around the signing periods and twice a week otherwise.

Documents that are only ever read whole (college box scores, overviews and leaders, NFL leaderboards, recruiting classes, stored game insights) rest as deflated JSON (`convex/pack.ts`), a fifth to an eighth of their size. NFL readers find the latest season and the season list in one catalog document that publication keeps, not in every season's control document.

The home page opens on a football drawn with three.js (`src/components/hero/`), made in code with no model or image to download. Stat leaders and small leaderboard charts circle it as ordinary linked cards, stacked under or over the canvas by depth so the ball hides the ones behind it. Scrolling to a league's panel moves the ball beside it, deals that league's cards and changes the ball: plain for the NFL, white-striped for college. three.js loads after the page is interactive; a browser without WebGL gets a flat ball, reduced motion gets a still scene, and a button pauses the motion.

Missing statistics mean unknown, not zero. Regular season and postseason stay separate. Career totals cover only the seasons available in the dataset. Scores are snapshots refreshed hourly while games are played, not a live feed.

## Development

Use Node.js 22.13 or newer, Bun and the Vercel CLI (`bun add -g vercel`). Install dependencies with `bun install --frozen-lockfile`.

Settings are stored in the Vercel project's environment variables, not in a local file. Link the checkout once with `vercel link --repo`, then `bun run dev` starts Next.js through `vercel env run`, which fetches the project's Development values for that one process and writes nothing to disk. The Development environment reads the same backend as Production, so a local page shows the published data; no deployment is selected by the repository. To run another command with the same settings, prefix it: `vercel env run -- bun run build`.

The repository holds no deployment name, account or key. Each value is set where it is used:

| Setting                  | Where it is set                                                            | Used for                                                                                                     |
| ------------------------ | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_CONVEX_URL` | Vercel environment variables: Production, Preview and Development          | The backend the server reads from. Only modules marked `server-only` read it, so it is not sent to browsers. |
| `CRON_SECRET`            | Vercel environment variables, Production only, stored as a sensitive value | Authorizes the operator-only cache invalidation route.                                                       |
| `CONVEX_DEPLOY_KEY`      | The operator's shell only                                                  | Optional for the `data:*` commands, which otherwise use the saved CLI login. The website does not need it.   |
| `NFLVERSE_DAILY_POLICY`  | The backend's own environment settings                                     | Turns the scheduled NFL source check on.                                                                     |

Add or change a value with `vercel env add <name> <environment>` or in the project's settings. `.env*` files stay ignored by git; nothing in the scripts reads one.

`bun run test:unit` fails if a tracked file names a real deployment, a hosting account or a local machine, or if a browser module reads one of these settings (`__tests__/unit/repo-secrets.test.ts`). Use names that start with `synthetic-` in tests.

### Formatting

`nix develop --impure` (or direnv with `use flake . --impure`) enters the development shell and formats the tree with treefmt, printing how many files it changed. Run `treefmt` at any time to format again. oxfmt formats TypeScript, CSS, JSON, Markdown and YAML at its default width of 100 columns; alejandra, deadnix and statix handle Nix. The same formatters are on `PATH` inside the shell for editors.

## Verification

```sh
bun run lint
bun run typecheck
bun run test
```

Every test lives in `__tests__` and runs with `bun test`. `bun run test` runs the three offline suites in turn; each has its own script, and a single file runs the same way:

| Script         | Runs                                            | One file                                                             |
| -------------- | ----------------------------------------------- | -------------------------------------------------------------------- |
| `test:unit`    | `__tests__/unit` and `__tests__/integration`    | `bun test ./__tests__/unit/ui-format.test.ts`                        |
| `test:convex`  | `__tests__/convex`, the backend against a fake  | `bun test ./__tests__/convex/pack.test.ts`                           |
| `test:ui`      | `__tests__/ui`, components in a jsdom document  | the script's command with the file in place of `./__tests__/ui`      |
| `test:browser` | `__tests__/browser`, Playwright against a build | needs a build and settings: `vercel env run -- bun run test:browser` |

The UI suite needs the document that `__tests__/ui/setup.ts` preloads, so a bare `bun test` leaves it out: `bun test --preload ./__tests__/ui/setup.ts --path-ignore-patterns '**/fixtures/**' ./__tests__/ui/search.test.tsx` runs one of its files. The test suites use synthetic data and do not require production access. Use `vercel env run -- bun run build` to check the frontend build against the development configuration.
