# Offline tests

Run both suites from the repository root:

```sh
bun test
bun run test:convex
```

| Suite                                                                     | Scope                                                                                                                                                    |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Bun: `__tests__/unit/`                                                    | Question parsing, input normalization, IDs, UI rendering, chart semantics and test safety                                                                |
| Bun: `__tests__/integration/`                                             | Public route contracts, cache/authentication behavior and retired endpoints                                                                              |
| Vitest: `convex/nflverse/model.test.ts`                                   | Synthetic one-season modeling, identities, missing values, team scopes and derived metrics                                                               |
| Vitest: `convex/native.test.ts`                                           | In-memory compact snapshots, incremental reuse, admission, leases, batch replay, shared-content cleanup, signed pagination and injected-source refreshes |
| Bun: `convex-client-auth.test.ts`, `convex-operator.test.ts`              | Injected authentication, target confirmation, complete/fresh usage, team-scope admission, reservations and CLI limits                                    |
| Bun: `cache-policy.test.ts`, `game-plays.test.ts`, `image-config.test.ts` | Cache keys/tags, missing/error handling, play-page recovery/retention and bounded image variants                                                         |

`bunfig.toml` roots Bun discovery here and preloads `setup.ts`. The preload rejects live-write opt-ins and strips inherited Convex credentials/deployment URLs, cron secrets and dotenv private keys. `vitest.config.ts` separately selects `convex/**/*.test.ts` in an edge-runtime environment; those tests use `convex-test` and synthetic inputs rather than a remote deployment.

The public API fixture suite runs in a child process through `integration/isolated-contracts.test.ts`. Bun's `mock.restore()` does not undo `mock.module()`, so its server/cache mocks must not share a process with other suites. Fixture files are excluded from ordinary Bun discovery; the launcher explicitly includes the route suite.

Keep fixtures synthetic and inject I/O boundaries. Default runs require no deployment or live source data and do not prove production coverage. `convex/nflverse/memory.test.ts` is skipped unless `NFLVERSE_LIVE_PROFILE=1` is explicitly set: that optional check fetches public NFLverse data in a fresh process, mocks every Convex call and measures peak RSS against a 400 MiB target. It does not verify deployed memory or billing. See [fixtures/README.md](fixtures/README.md) for fixture conventions and [the operator guide](../scripts/CONVEX.md) for explicit live operations.
