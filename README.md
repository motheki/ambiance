# Ambiance

An NFL statistics explorer built with Next.js 16, React 19, MotherDuck, shadcn/ui and Recharts. NFLverse data is imported into a central warehouse; browsing never downloads source datasets or exposes database credentials.

## What works

- Ask bounded statistical questions such as **Who had the most passing yards in 2023?**, **Rushing touchdowns leaders in 2024**, or **Patrick Mahomes passing yards in 2023**.
- Search players by name, season, team and position with server-side pagination.
- Explore player season/career observations, team schedules and records, game box scores and play-by-play.
- Inspect source attribution, retrieval times and coverage. Missing statistics remain unknown; regular season and postseason are kept separate.

The question box supports passing, rushing and receiving yards or touchdowns for one regular season. It is a deterministic query interface, not arbitrary natural-language-to-SQL: unsupported questions are rejected with guidance. Leaderboards return at most ten rows, with shared ranks for ties. Career views describe observed data, not a promise of complete careers.

## Data architecture

The importer follows the published loaders and assets in [nflreadpy](https://github.com/nflverse/nflreadpy), pinned to a reviewed revision. It inventories release assets, retains source bytes and checksums, writes Parquet, builds an immutable local DuckDB publication, validates it, and copies it into MotherDuck `my_db`.

| Schema               | Purpose                                                                     |
| -------------------- | --------------------------------------------------------------------------- |
| `nflverse_raw`       | All imported source variants, kept separate to prevent double counting      |
| `nflverse_meta`      | Asset provenance, licenses, exclusions, validation and publication identity |
| `football_staging`   | Observed games, historical players, teams, metrics and coverage             |
| `football_analytics` | Searchable player seasons and aggregates used by the app                    |
| `football_raw`       | Compatibility schema; the retired direct-source importer is disabled        |
| `nfl`                | Retained legacy production tables, untouched by this importer               |

“All historical data” means all available assets in the discovered source inventory, not every NFL fact since the league began. Coverage varies by dataset. The public explorer includes older roster-only seasons, with unknown game statistics left empty. Canonical weekly player/team facts drive counting aggregates; overlapping source variants and seasonal summaries are never added together. Supplementary observations retain their own scope and attribution.

Games use NFLverse game IDs and players use GSIS IDs, with explicit source fallbacks and unambiguous legacy aliases. Older records without source IDs use documented local identifiers. Team IDs retain the existing franchise mapping where known; historical teams without a supported mapping remain distinct. Historical branding/alignment is not reconstructed. A profile requested for an unavailable season shows its latest observed season with an explicit notice.

The UI uses position-specific production summaries, keeps non-additive context separate, formats numbers to at most two decimal places, and uses a tan light palette while preserving team colors and logos. See [ARCHITECTURE.md](ARCHITECTURE.md) for the frontend/backend contract, caching strategy, source semantics, and the decision to keep MotherDuck access server-side rather than add DuckDB-WASM.

Core NFLverse data is attributed under its published CC-BY terms. FTN/share-alike and datasets with unverified data licenses remain in private raw tables and are not served through public routes. See `/sources` and `/methodology` for attribution and interpretation.

## Development

Use Node 24 and Bun 1.4.4 (Node 22.13+ is supported):

```sh
bun install --frozen-lockfile
cp -n .env.example .env.local
bun run dev
```

The server needs `AMBIANCE_MOTHERDUCK_TOKEN`, `AMBIANCE_MOTHERDUCK_HOST=pg.us-east-1-aws.motherduck.com`, and `AMBIANCE_MOTHERDUCK_DATABASE=my_db`. Existing `.env.local` encryption is loaded through dotenvx and `.env.keys`. Keep credentials and encryption keys private, never in `NEXT_PUBLIC_*` or git.

MotherDuck reads use a certificate-verified PostgreSQL connection. Next.js caches successful reads for short bounded periods; a successful data publication is visible after cache expiry (at most 15 minutes), or authenticated `POST /api/nfl/revalidate` with `CRON_SECRET`.

## Import and refresh

Python 3.12 handles ingestion; Node handles the application. Full setup and recovery commands are in [scripts/README.md](scripts/README.md).

The [data-refresh workflow](.github/workflows/data-refresh.yml) runs daily at **10:17 UTC** and can be dispatched manually. It refreshes release metadata, re-downloads changed assets, validates a complete publication, and atomically publishes owned tables. Failed acquisition or validation leaves the last published database available. A repository `AMBIANCE_MOTHERDUCK_TOKEN` secret is required. Download cache is an optimization, not durable database state.

The schedule becomes active once this workflow is on `master`. Vercel automatically deploys pushes to `master`; feature branches produce preview deployments. The old Vercel ingestion schedule is removed, and its authenticated endpoint returns `410 REFRESH_MOVED` to prevent competing ESPN writes. The existing production deployment keeps its old configuration until the new code is deployed.

## Verification

```sh
bun run lint
bun run typecheck
bun test
bun run build
bun run test:e2e:ui        # Isolated synthetic UI regression
bun run data:verify       # Live read-only warehouse + application checks
```

Default tests strip database credentials and never ingest data. Python ingestion checks run separately as documented in the operator guide. The legacy `test:sql` rollback test is only for an empty warehouse and must not be run against the populated database.

No new production deployment is implied by local code or warehouse updates. Deployment requires the reviewed commit to be pushed through the repository's release flow.
