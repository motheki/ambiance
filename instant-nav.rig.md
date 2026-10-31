# instant-nav rig: public NFL explorer

## Build and run

```sh
bunx playwright install chromium
bun run test:e2e:build
bun run test:e2e
# Focused navigation run after the test build:
bun run test:e2e tests/e2e/instant.spec.ts
```

- **Build:** `test:e2e:build` prepares self-hosted DuckDB assets, then sets `EXPOSE_TESTING_API=1 NEXT_DIST_DIR=.next-test` for the Next build.
- **Server:** Playwright owns `http://localhost:3108`, refuses an existing listener, and tears down its server afterward. Its actual command is `EXPOSE_TESTING_API=1 NEXT_DIST_DIR=.next-test npm start -- --port 3108`; Bun remains the package/test entry point.
- **Testing API:** enable it at both test build and test startup. Next reloads `next.config.ts` at startup; the instant server lock must remain enabled. Normal preview/production builds and starts leave `EXPOSE_TESTING_API` unset.
- **Prerequisite:** actual published 2025 and 2026 NFL snapshots in `my_db.nfl`, accessible with server-only `AMBIANCE_MOTHERDUCK_TOKEN`, `AMBIANCE_MOTHERDUCK_HOST`, and `AMBIANCE_MOTHERDUCK_DATABASE=my_db`. Use `cp -n .env.example .env.local` to preserve existing configuration. No login, draft capability, or write opt-in is needed.
- **Coverage:** 25 UI tests and 6 instant-navigation tests (31 total). Run the complete suite against the revision being verified; historical draft/Convex results do not verify the public explorer.
- **Runtime/CI:** use Node 26 and Bun 1.4.4; Node 22.13+ remains supported. `.github/workflows/checks.yml` uses commit-pinned actions for lint, typecheck, unit tests, and a normal build without database credentials. Browser tests require the separate local test build and published data described above.

## Read-only boundaries

Both specs use fresh empty browser storage, block service workers, disable traces/video/screenshots, and disable retries. Browser interception permits only same-origin GET/HEAD requests to pages/assets or `/api/nfl`, plus external GET image requests. Unexpected writes, retired API calls, cron calls, or external API requests are aborted and fail the test. Handlers use `route.fallback()`, not `continue()`, so they preserve the real `@next/playwright` dynamic-content lock.

The UI spec separately uses the request fixture for read-only API assertions: `/api/nfl`, retired endpoint GETs returning 410, and an explicitly unauthenticated cron GET returning 401. It never supplies `CRON_SECRET` or invokes an authorized import. The suite checks for no private credential/capability/draft storage and no login/drafting controls. All retired HTTP method exports are tested directly in unit tests, not through remote mutation requests.

Reads serve published NFL snapshots; the browser does not poll or subscribe to live database changes. Browser search is local, using the pinned self-hosted `1.33.1-dev110.0` WASM worker with no MotherDuck credentials or CDN. UI search tests require the exact status `DuckDB local search` and reject `Local search · fallback` or `Local search is running in compatibility mode` as proof of the normal WASM path.

## Instant contracts

Source of truth: [`tests/e2e/instant.spec.ts`](tests/e2e/instant.spec.ts), [`src/components/nfl-data-boundary.tsx`](src/components/nfl-data-boundary.tsx), and the route files. Cache Components and Partial Prefetching are enabled. Request inputs and database reads remain behind Suspense; do not replace the lock with a mocked dataset or artificial delay.

| Route / navigation label     | Shell test ID       | Heading while locked    | Deferred content test ID |
| ---------------------------- | ------------------- | ----------------------- | ------------------------ |
| `/` / Players                | `nfl-shell`         | `NFL explorer`          | `nfl-content`            |
| `/teams` / Teams             | `teams-shell`       | `NFL teams`             | `teams-content`          |
| `/games` / Games             | `games-shell`       | `NFL games`             | `games-content`          |
| `/sources` / Sources         | `sources-shell`     | `Know your sources.`    | `sources-content`        |
| `/methodology` / Methodology | `methodology-shell` | `How the numbers work.` | `methodology-content`    |

Every navigation assertion requires the destination shell and heading to be visible while its content is absent. Inside the shell, `nfl-loading` must be visible with status text `Loading the published NFL snapshot…` and three `[data-slot="skeleton"]` elements. The selected link in `navigation` named `Main navigation` must have `aria-current="page"`. After releasing the lock, the content appears and the loading fallback disappears.

The initial `/` test asserts the **actual fallback heading** `NFL explorer`, not the loaded hero heading. After release, it expects `nfl-content` and `Every number has a story.`. Do not require that hero before dynamic content streams.

Navigation starts from `/sources`, except Sources starts from `/methodology`. The destination has not already been visited, avoiding a false pass from retained full-page history. These five navigation tests use bare paths with no query string. Real season-query routes and dynamic player routes exist; they are covered by UI tests, not by these five instant-navigation cases.

`/players/[id]` uses `player-shell`, fallback title `NFL player profile`, and `player-content`, but has no dedicated instant-lock test. Sources and Methodology retain static explanatory content outside their live metadata boundaries. Do not infer that every route's loaded heading is also its fallback.

## UI coverage and selectors

[`tests/e2e/ui.spec.ts`](tests/e2e/ui.spec.ts) compares actual rendered values to an independent oracle over `/api/nfl`, rather than deriving expectations from the production search implementation or visible rows.

- Search: region `Player explorer`; searchbox `Search players by name, team, or position`; literal queries including quotes, `%`, `_`, and SQL-shaped strings; intersections of team/position filters; 25-row pagination; null-last numeric sorting; A–Z names; 2025/2026 data changes.
- Profiles/teams/games: actual biography, statistics, latest team scores, roster counts, scored W–L–T, and schedule filters. Player links preserve `?season=YEAR`.
- Navigation/accessibility: real anchors, `Skip to content`, keyboard-visible focus, keyboard search/clear, and active navigation state.
- Theme: CSS light/dark system preference changes without reload or loss of search state. No account theme setting is required.
- Mobile: 375px viewports across the five main routes, a player profile, and not-found; wide tables scroll within `[data-slot="table-container"]`, not the document.
- Recovery: `nfl-not-found`, heading `Page, player, or season not found.`, and native anchor `Back to NFL explorer` for an unknown route, unknown player, or invalid season. The same-path invalid-query regression uses the `2025 season` and `2026 season` shortcuts from `/?season=2024`, asserting the valid URL, `nfl-content`, and selected-season label after keyboard activation.
- Provenance: `nfl-source`, `nfl-as-of`, raw row counts, source licenses/URLs, timestamps, and selected-season methodology totals.

The boundary also defines `nfl-empty` for an absent publication and `nfl-data-error` for backend failures. Those states must not be confused with a successful loaded snapshot; these live-data specs require content and do not establish exhaustive outage-state coverage.

## Operations outside this rig

Data publication is an administrator operation: `bun run data:refresh` defaults to offline catalog validation; `bun run data:refresh --apply --confirm-database my_db` explicitly writes the public warehouse. Vercel Production has the MotherDuck token, host, database, and server-only bearer `CRON_SECRET` configured. The `master` production deployment activates the daily 10:00 UTC cron. Scheduling does not establish a successful run. Neither importing nor authorized cron execution belongs in these read-only tests.

The separate optional warehouse check is `NFL_LIVE_TEST=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/nfl-live.test.ts`. It requires configured credentials and explicit authorization: one check reads native aggregates/publication state; the other exercises concurrency and stale-run rejection with lock-row writes inside transactions that are rolled back. It does not import or publish data and must not be described as a read-only browser test.

Private legacy archives and board models remain separate administrator/code references. The completed archive migration retained 614 documents (44 drafts, 1 snapshot, 568 players, 1 head), left 30 existing MotherDuck drafts unchanged, and inserted nothing on an idempotent rerun. Owner-only verification artifacts remain ignored under `data/private-legacy-migration/`; no keys, row data, or source fingerprints belong in test reports or documentation. Public board/draft endpoints are retired with 410 responses.

This loop builds and tests locally; it does not deploy. Release through a jj feature branch/bookmark, GitHub PR, and merge to `master` for the existing Vercel `ambiance` auto-deploy. The canonical production domain is `ambiance-five.vercel.app`; verify the deployed commit before testing a revision there. Do not use ad-hoc Vercel CLI production deployments.
