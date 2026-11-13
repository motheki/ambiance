# Offline tests

Run both suites from the repository root:

```sh
bun test
bun run test:convex
```

| Suite                                   | Scope                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Bun: `__tests__/unit/`                  | Question parsing, input normalization, IDs, UI rendering, chart semantics and test safety                                       |
| Bun: `__tests__/integration/`           | Public route contracts, cache/authentication behavior and retired endpoints                                                     |
| Vitest: `convex/nflverse/model.test.ts` | Synthetic one-season modeling, identities, missing values, team scopes and derived metrics                                      |
| Vitest: `convex/native.test.ts`         | In-memory Convex generations, batches, activation, failure preservation, queries and the refresh runner with an injected source |

`bunfig.toml` roots Bun discovery here and preloads `setup.ts`. The preload rejects live-write opt-ins and strips inherited Convex credentials/deployment URLs, cron secrets and dotenv private keys. `vitest.config.ts` separately selects `convex/**/*.test.ts` in an edge-runtime environment; those tests use `convex-test` and synthetic inputs rather than a remote deployment.

The public API fixture suite runs in a child process through `integration/isolated-contracts.test.ts`. Bun's `mock.restore()` does not undo `mock.module()`, so its server/cache mocks must not share a process with other suites. Fixture files are excluded from ordinary Bun discovery; the launcher explicitly includes the route suite.

Keep fixtures synthetic and inject I/O boundaries. Neither suite requires a real deployment, acquires live source datasets or proves production coverage. See [fixtures/README.md](fixtures/README.md) for fixture conventions and [the operator guide](../scripts/CONVEX.md) for explicit live operations.
