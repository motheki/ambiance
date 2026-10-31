# Tests

```sh
bun test                         # Bun-native offline suite
bun run test                     # Same offline suite
bunx playwright test --list      # Enumerate separate public API E2E checks
bun run test:e2e:ui              # Build isolated synthetic UI and run browser regressions
```

`bunfig.toml` roots discovery here and preloads `setup.ts`. The preload rejects live-write opt-ins and removes inherited database credentials. Ordinary tests use synthetic SQL clients/fetchers: no source acquisition, real database writes, or private data artifacts. The application tests use Bun; Python ingestion regression checks run separately with `python3 -B scripts/test-nflverse.py` (standard library only).

| Directory      | Scope                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------- |
| `unit/`        | Source parsing/fetch policy, queries, ingestion contracts, configuration and UI helpers     |
| `integration/` | Public store/retired routes and child-process contract suites                               |
| `fixtures/`    | Synthetic helpers and process-isolated PG/Next mocks; [isolation rules](fixtures/README.md) |
| `e2e/`         | Separate Playwright synthetic UI and public HTTP API checks, excluded from Bun discovery    |

`fixtures/football.ts` supplies synthetic ESPN-shaped source objects, not actual NFL observations. `fixtures/football-import.ts` exports `batch` and `fake` without registering tests or opening connections; test files should not import other test files for helpers.

`scripts/test-enrichment.py` uses the pinned DuckDB runtime for offline reconciliation checks, including height units, percentage normalization, and traded-player team totals. Run it with the ingestion virtual environment. CI installs only DuckDB for these synthetic tests; it does not load real NFL files or connect to MotherDuck.

## Credential-free UI regression

```sh
bunx playwright install --with-deps chromium
bun run test:e2e:ui
# Equivalent fixture-isolated build and browser runner:
node __tests__/e2e/run-ui.mjs
```

The runner builds a test-only production app in `.tooling-verification/ui-*`, adds synthetic fixture routes only in that copy, and runs Chromium against a temporary loopback port. It strips credentials, does not load dotenv files, and disables ingestion. The real server facade and public API routes remain unchanged. No real NFL data, populated warehouse, or upstream ingestion is required. Never deploy this fixture build; traces and failure artifacts stay under its scratch directory.

CI runs this regression after the existing checks. It proves UI behavior with fixtures, not live-data coverage.

## Opt-in MotherDuck SQL verification

```sh
bun run test:sql --rollback-only --confirm-database my_db
```

This requires real database credentials and refuses existing `football_*` schemas. It executes DDL, synthetic bulk publication, idempotency, search, profile queries and event-index shrink in one transaction, then rolls everything back and verifies the schemas are absent. It never fetches upstream sources or touches the retained production `nfl` schema. It is separate from `bun test` and proves SQL compatibility, not historical coverage or concurrent publication.

## Public API E2E prerequisites and limits

The separate public API E2E suite requires a published NFLverse warehouse and server-side read credentials. Run `bun run data:verify` first for a read-only check of the actual serving contract.

With a populated warehouse:

```sh
bunx playwright install chromium
bun run test:e2e:build
bun run test:e2e
```

Playwright owns loopback port 3108 and `.next-test`, disables cron ingestion in its server environment, and never seeds or migrates a database. These are API contract checks, not full browser coverage of search, navigation, charts or empty/error states. Passing offline tests proves neither live source coverage nor deployment; no fixed test count is a release guarantee.

Test maintainers should add deterministic contracts here and keep live-data checks separate. Never enable a write opt-in to run the default suite.
