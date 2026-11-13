# Offline tests

Run both suites from the repository root:

```sh
bun test
bun run test:convex
```

| Suite                                                                     | Scope                                                                                                              |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Bun: `__tests__/unit/`                                                    | Parsing, normalization, UI/chart semantics, authentication, confirmed sequential imports and resume/error behavior |
| Bun: `__tests__/integration/`                                             | Public route contracts, caches/authentication and retired endpoints                                                |
| Vitest: `convex/nflverse/{model,historical,model_metrics,source}.test.ts` | Identities, historical unattributed observations, missing values, scopes and source decoding                       |
| Vitest: `convex/native.test.ts`                                           | Snapshots, incremental reuse, leases, replay, shared-content GC, signed pagination and injected refresh            |
| Vitest: `convex/nflverse/{daily,source_revision}.test.ts`                 | Shared manual/daily checkpoints, pinned-source races, semantic no-ops and zero-load/write unchanged checks         |
| Vitest: `convex/{content_codec,content_imports,player_bloom}.test.ts`     | Native compression, legacy compatibility, corrupt/oversized payloads and no-false-negative player filtering        |
| Vitest: season-selection regression                                       | Constant generation reads for explicit-season requests with 107 active seasons                                     |
| Vitest: `convex/questions_scaling.test.ts`                                | Compressed 107-season career queries, bounded name-page reads, substring equivalence and identity disambiguation   |

Financial-cap tests have been replaced by assertions that paid publication is not blocked by former storage/I/O thresholds. Platform/integrity checks remain tested. Old financial receipts remain schema-compatible without enabling retired admission functions.

`bunfig.toml` roots Bun discovery here and preloads `setup.ts`, which rejects live-write opt-ins and strips inherited Convex credentials/URLs, daily policy, obsolete usage credentials, cron secrets and dotenv private keys. Vitest separately selects `convex/**/*.test.ts` in an edge runtime with synthetic data and `convex-test`, not a remote deployment.

The public API fixture suite runs in a child process through `integration/isolated-contracts.test.ts`. Bun's `mock.restore()` does not undo `mock.module()`, so server/cache mocks must not share a process with other suites. Fixtures are excluded from ordinary discovery.

## Optional public-source checks

```sh
NFLVERSE_LIVE_PROFILE=1 node_modules/.bin/vitest run convex/nflverse/memory.test.ts
NFLVERSE_LIVE_COMPRESSION=1 node_modules/.bin/vitest run convex/nflverse/compression.test.ts
```

These download public data only and perform no real Convex writes. The 2025 full-play profile uses a fresh process, no forced garbage collection and a 448 MiB RSS target, retaining 64 MiB below the 512 MiB runtime ceiling. Compression measurements compare the same modeled facts and include native binary bytes and conservative control/index allowances. They do not measure deployed memory, billed storage or team-wide usage.

Default tests require no deployment or live source and do not prove production population. See [fixtures/README.md](fixtures/README.md) and [operations](../scripts/CONVEX.md) for explicit live verification.
