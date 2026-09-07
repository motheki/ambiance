# Ambiance

An auditable full-PPR fantasy football draft room built with **Next.js 16 App Router, React 19, MotherDuck, Tailwind CSS 4, and shadcn/ui**. No Python runtime or build tools are required.

The application uses MotherDuck through its PostgreSQL-compatible endpoint with certificate-verified TLS. The preserved 568-player board has been imported; live checks verified capability isolation, persistent draft saves, and concurrent revision checks.

## Run locally

Use Node 22.13+ (Node 24 recommended) and Bun. `bun.lock` is the only current lockfile.

```sh
bun install
cp .env.example .env.local
# Supply AMBIANCE_MOTHERDUCK_TOKEN securely in .env.local; never commit it.
# Fetch real public inputs, or use an existing saved artifact.
bun run data:build --season 2026
node --import tsx scripts/import-motherduck.ts --dry-run
bun run dev
```

Configure these server-only variables in `.env.local`:

- `AMBIANCE_MOTHERDUCK_TOKEN`: a read/write token, already stored as a Vercel secret. Never use a `NEXT_PUBLIC_*` variable or a credential-bearing URL.
- `AMBIANCE_MOTHERDUCK_HOST=pg.us-east-1-aws.motherduck.com`
- `AMBIANCE_MOTHERDUCK_DATABASE=my_db`

The existing database is `my_db`; application tables live in `my_db.ambiance`. The server connects through the PostgreSQL-compatible endpoint with certificate-verified TLS. No local Convex server is needed.

Importing is an administrator CLI operation, not a public browser mutation. Dry-run is the default and makes no database connection or writes. The authorized apply command is:

```sh
node --env-file=.env.local --import tsx scripts/import-motherduck.ts --apply --confirm-database my_db
```

Apply creates additive tables and atomically publishes an immutable snapshot; it retains prior snapshots and drafts. Existing `data/draft/draft-board.json` artifacts can be imported without rebuilding. See [ingestion documentation](scripts/README.md). `bun run data:import` runs the MotherDuck importer with `.env.local` and defaults to dry-run.

Open the URL printed by Next.js (normally http://localhost:3000). Missing configuration shows setup instructions; no published board shows an empty state; connection failures show retry. No fabricated rankings are shown.

The requested Vercel CLI deployment target is a **preview of the existing `ambiance` project**, not production. Verify that project and its Preview environment have the server-side configuration before deploying; keep the testing API disabled. Do not use `--prod` or create a replacement project.

## Draft room

- Search and filter by position, availability, injury watch, or your roster; sort the board and inspect player history, projections, injury evidence, coaching changes, and attributed news.
- Mark opponents' picks **Taken**, your picks **Mine**, choose your snake-draft slot, and undo picks. Roster-aware recommendations reserve starting slots and defer K/DST and injury stashes.
- Save and restore validated version-1 JSON backups. Reset/restore requires confirmation and downloads the current state first. Snapshot-bound Convex backups reject a snapshot mismatch: they need a separate reviewed conversion or migration, not automatic restore.
- MotherDuck stores immutable board snapshots and draft state in `my_db.ambiance`. A cryptographically random browser capability grants access to one private draft; only its SHA256 hash is stored in the database. There is no account or list of other drafts. SQL transactions compare the expected revision and serialize saves and publication through the board head to prevent publish/save write skew.
- Browser storage holds the private capability, **not** draft data. Clearing storage loses access: export backups before switching browsers/devices. Backups transfer state, not access to the same live draft. Avoid sharing browser profiles or capabilities.
- Publishing a new board retains prior immutable snapshots and database drafts. Old drafts report `BOARD_CHANGED`; they are never silently rebound or overwritten. Export before refreshing the board, and explicitly start a new draft afterward. Legacy backups lacking a snapshot ID remain validated against season, league, and player IDs.
- The browser checks same-origin `/api/board` and `/api/draft` routes every four seconds and on focus. This is polling, not WebSocket subscriptions. Only explicit draft actions write state.

Convex source and tests remain as legacy migration references, not active runtime. Existing Convex draft records have not been migrated or deleted.

Routes: `/` (draft room), `/sources` (coverage/provenance), `/methodology` (scoring assumptions).

## Data and scoring

Defaults: 12 teams, full PPR, 1 QB, 2 RB, 2 WR, 1 TE, 1 FLEX, 6 bench, 1 K, 1 DST, four-point passing touchdowns. Supported lineup overrides:

```sh
bun run data:build --season 2026 --teams 10 --wr 3 --flex 2 --bench 5
bun run data:build --season 2026 --offline
```

The Node pipeline preserves FantasyPros consensus/market order, ESPN projections/coaching, nflverse historical statistics/injury reports, DynastyProcess IDs, ffopportunity, Sleeper metadata, and dated editorial context in `src/data/draft-context.json`. Outputs are JSON, CSV, and `source-audit.json` under ignored `data/draft/`. Required-source failures do not replace the previous board; offline rebuilds retain original retrieval dates. Feed refreshes do not re-review editorial notes. External feeds are refreshed by the CLI, not polled by the UI.

The board blends 70% consensus rank with 30% positional-value rank, flex-aware replacement, bounded historical adjustments, and explicit planned-game allowances. Market order is not actual ADP. Missing historical data is not zero, and missing statistical games do not establish injury absences. See [pipeline documentation](scripts/README.md) for numerical parity, source coverage, and limitations.

The old generic DuckDB all-season sync, table inspection, and export CLI has been retired rather than recreated as a parallel database. Its ignored local database files are untouched. The Next app replaces the standalone generated HTML; the draft model and source-ingestion workflow are ported to TypeScript.

## Rendering and verification

Cache Components and Partial Prefetching keep navigation, headings, and useful loading states in the shared shell. Live server-side MotherDuck reads stream behind focused Suspense boundaries and are not cached across requests. Default Next links prefetch the shared shell; no link requests a full per-URL prefetch.

```sh
bun run lint
bun run typecheck
bunx vitest run
bun run build
```

There is no `test` script; invoke Vitest directly. For copy-only changes in the board UI, focused lint is:

```sh
bunx eslint src/components/board-primitives.tsx src/components/board-load-error.tsx src/components/methodology.tsx src/lib/board-types.ts
```

Production-mode browser tests require configured MotherDuck access and a successfully imported real board. `AMBIANCE_E2E_DATABASE=my_db` is explicit opt-in to actual remote draft writes under isolated random capabilities. Independently confirm that the server targets `my_db.ambiance`; the opt-in does not configure the server. Tests retain those records and perform no destructive cleanup. Do not use real user capabilities or enable capability-bearing traces, HAR, or network/debug logs.

```sh
bunx playwright install chromium
bun run test:e2e:build
AMBIANCE_E2E_DATABASE=my_db bun run test:e2e
```

Playwright owns port 3108, serves `.next-test`, and tests persistence, backup/restore, filtering, dialogs, mobile navigation, and `@next/playwright` instant shells. Its current server command still invokes `npm start` internally; the commands above are the Bun entry points. The testing API is enabled **only** by `EXPOSE_TESTING_API=1` during both the test build and Playwright-owned server startup; normal preview/production builds and startup leave it disabled. See [the navigation test rig](instant-nav.rig.md). The raw-cache parity test skips on fresh checkouts without the optional local historical fixture. Historical Convex test passes do not verify the MotherDuck replacement.

To preview a normal production build alongside development and tests, use a separate output directory (testing API disabled):

```sh
NEXT_DIST_DIR=.next-preview bun run build
NEXT_DIST_DIR=.next-preview bun run start --hostname 127.0.0.1 --port 3109
```

The repository also retains a Nix/devenv shell configured for Node/npm; that does not make npm canonical. Use Bun and retain `bun.lock` when changing dependencies.

Framework references: [App Router](https://nextjs.org/docs/app), [Cache Components](https://nextjs.org/docs/app/guides/migrating-to-cache-components), [Partial Prefetching](https://nextjs.org/docs/app/guides/adopting-partial-prefetching), [MotherDuck](https://motherduck.com/docs/), [shadcn/ui](https://ui.shadcn.com/docs/installation/next).
