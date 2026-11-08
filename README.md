# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, Convex, shadcn/ui and Recharts. NFLverse data is imported into a central warehouse; browsing never downloads source datasets or exposes database credentials.

## What works

- Ask bounded statistical questions such as **Who had the most passing yards in 2023?**, **Rushing touchdowns leaders in 2024**, or **Patrick Mahomes passing yards in 2023**.
- Search players by name, season, team and position with server-side pagination.
- Explore player season/career observations, team schedules and records, game box scores and play-by-play.
- Inspect source attribution, retrieval times and coverage. Missing statistics remain unknown; regular season and postseason are kept separate.

The question box supports passing, rushing and receiving yards or touchdowns for one regular season. It is a deterministic query interface, not arbitrary natural-language-to-SQL: unsupported questions are rejected with guidance. Leaderboards return at most ten rows, with shared ranks for ties. Career views describe observed data, not a promise of complete careers.

## Data architecture

The TypeScript importer inventories NFLverse Parquet and CSV assets, builds a local DuckDB warehouse and validates the existing football models. It exports immutable, compressed read models into Convex. All live player, team, game, search and question queries execute in Convex; publication changes one active pointer atomically. A private source archive preserves the migration baseline.

Heavy source acquisition runs in GitHub Actions. Public requests never perform ingestion or download raw datasets. Source versions, licenses, exclusions and validation receipts are retained. See [the Convex operator guide](scripts/CONVEX.md) for imports, rebuilding, verification and recovery.

Historical coverage means supported assets in the discovered source inventory, not every NFL fact since the league began. Coverage varies by dataset. The public explorer includes older roster-only seasons, with unknown game statistics left empty. Canonical weekly player/team facts drive counting aggregates; overlapping source variants and seasonal summaries are never added together. Supplementary observations retain their own scope and attribution.

Games use NFLverse game IDs and players use GSIS IDs, with explicit source fallbacks and unambiguous legacy aliases. Older records without source IDs use documented local identifiers. Team IDs retain the existing franchise mapping where known; historical teams without a supported mapping remain distinct. Historical branding/alignment is not reconstructed. A profile requested for an unavailable season shows its latest observed season with an explicit notice.

The UI uses position-specific production summaries, keeps non-additive context separate, formats numbers to at most two decimal places, and uses pure white light-mode and pure black dark-mode surfaces while preserving team colors and logos. See [ARCHITECTURE.md](ARCHITECTURE.md) for the frontend/backend contract, caching strategy, source semantics, and the bounded Convex query contract.

Core NFLverse data is attributed under its published CC-BY terms. FTN/share-alike and datasets with unverified data licenses remain in private raw tables and are not served through public routes. See `/sources` and `/methodology` for attribution and interpretation.

## Development

Install [Nix](https://nixos.org/download/) and [devenv](https://devenv.sh/getting-started/), then enter the pinned Node 24/Bun environment directly:

```sh
devenv shell
bun install --frozen-lockfile
cp -n .env.example .env.local
bun run dev
```

`devenv up` starts the web process, and `devenv tasks run app:check` runs lint, type checks, offline tests and the build. Environment entry performs no package installation or data writes. `devenv.lock` pins the toolchain; CI uses Node 24 and Bun 1.4.4.

The server needs `NEXT_PUBLIC_CONVEX_URL`. Vercel's Convex integration manages the deployment key, and the build command deploys Convex functions and supplies the URL. Local development can select the connected dev deployment with `bunx convex deployment select example-deployment-3` and run `bunx convex dev --once`. Keep deploy/admin keys private; only the URL belongs in `NEXT_PUBLIC_*`.

## Import and refresh

The [data-refresh workflow](.github/workflows/data-refresh.yml) runs daily at **10:17 UTC** (04:17 CST / 05:17 CDT) and can be dispatched manually. GitHub may delay scheduled starts. It rebuilds from upstream sources without MotherDuck, validates the model, publishes to Convex and compares serving results with the local warehouse. It requires repository secret `CONVEX_DEPLOY_KEY`. If upstream assets change during a build, it retries with a fresh inventory up to three total attempts before publishing. Other failures are not retried automatically. Failed acquisition or import leaves the previous active publication intact. Scores are daily snapshots, not live updates; the games page shows when its schedule source was retrieved.

See [scripts/CONVEX.md](scripts/CONVEX.md) for explicit destination and confirmation arguments. New preview deployments require their own seed data. Vercel deploys pushes to `master`; the retired ingestion endpoint returns `410 REFRESH_MOVED`.

## Verification

```sh
bun run lint
bun run typecheck
bun test
bun run test:convex
bun run build
```

Default tests strip database credentials and never ingest data. The TypeScript refresh defaults to inventory-only; see the operator guide for explicit import, verification and publication commands.

No new production deployment is implied by local code or warehouse updates. Deployment requires the reviewed commit to be pushed through the repository's release flow.
