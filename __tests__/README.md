# Offline tests

```sh
bun test
```

`bunfig.toml` roots discovery here and preloads `setup.ts`. The preload rejects live-write opt-ins and removes inherited database credentials. Tests use synthetic SQL clients and fetchers; they do not acquire sources or write to a real database.

- `unit/` covers parsers, query contracts, React rendering, connection handling, and TypeScript refresh/publication behavior.
- `integration/` covers store and route contracts with synthetic dependencies.
- `fixtures/` supplies synthetic source objects and isolated module-mock suites. Its suites are launched explicitly by `integration/isolated-contracts.test.ts`.

Keep module mocks in isolated child processes because Bun's `mock.restore()` does not undo `mock.module()`. Shared helpers belong in fixtures rather than other test files. Offline tests do not demonstrate live upstream availability or production data coverage.

For operational warehouse checks, see [scripts/README.md](../scripts/README.md).
