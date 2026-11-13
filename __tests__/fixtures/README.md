# Offline fixtures

- `ui/football.ts` supplies labeled synthetic players, teams, games and metrics for rendering tests.
- `public-api.test.ts` exercises real routes and validation with mocked Convex-store and Next cache boundaries. It covers argument rejection, safe errors, successful-response caching, authorization and cache invalidation.

`integration/isolated-contracts.test.ts` launches the public API suite in its own Bun process. `bunfig.toml` excludes this directory from ordinary discovery; the launcher overrides that exclusion. Run `bun test` from the repository root to include it.

Bun's `mock.restore()` does not undo `mock.module()`. Keep process-global module mocks in the isolated suite; prefer injected dependencies in ordinary tests.

Use synthetic values only. Never add real credentials, private records, downloaded source datasets or live database calls. UI fixtures do not establish backend coverage or upstream availability. Native Convex test inputs live alongside their tests under `convex/`.
