# Offline fixtures

- `environment.ts`: synthetic credentials only.
- `fake-pool.ts`: connection checkout, queueing, transaction and retirement behavior without sockets.
- `motherduck-pool.test.ts` and `public-api.test.ts`: contract suites launched in separate Bun processes by `integration/isolated-contracts.test.ts`.

Bun's `mock.restore()` does not undo `mock.module()`. Keep PG/Next module mocks in child suites so they cannot affect other tests. `bunfig.toml` excludes this directory from ordinary discovery; the child launcher explicitly overrides that exclusion.

Fixture maintainers should inject fake clients/fetchers in ordinary tests and reserve process isolation for unavoidable module mocks. Run `bun test` from the repository root to include child-suite assertions.

Never add real credentials, private exports, downloaded source datasets or live database tests here. Synthetic fixtures do not demonstrate upstream availability or independent corroboration.
