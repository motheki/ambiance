# Data and application contract

Ambiance separates acquisition, modeling, database publication, server reads, and display. Public requests never call NFL source services or run ingestion.

## Boundaries

| Layer              | Owner                                   | Contract                                                                                          |
| ------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Source acquisition | `scripts/backfill-nflverse.py`          | Published NFLverse release assets, source bytes, checksums, license metadata, normalized Parquet  |
| Reconciliation     | `scripts/model-nflverse.py`             | Immutable DuckDB snapshot, source precedence, identity aliases, coverage and validation receipt   |
| Publication        | `scripts/publish-nflverse.py`           | Bulk upload into temporary MotherDuck storage; validated, atomic replacement of owned schemas     |
| Database transport | `src/lib/motherduck.ts`                 | Server credential, verified TLS, bounded pool, exclusive connection for each snapshot transaction |
| Queries            | `src/lib/nfl-store.ts`                  | Parameterized, bounded projections; plain serializable records defined in `nfl-types.ts`          |
| Next cache         | `src/lib/nfl-server.ts`                 | Validated arguments before cache keys, bounded freshness, shared `football` invalidation tag      |
| Presentation       | Server pages and `src/components/nfl-*` | Position-aware metrics, explicit unavailable values, small chart datasets at client boundaries    |

## Record semantics

- A player-season record establishes that the player appears in an imported source for that year. It does not establish a complete season of game statistics.
- Games and regular-season counting totals use canonical weekly facts. Alternative weekly releases may fill missing facts under explicit precedence; season summaries must never be added to the weekly facts that produced them.
- Advanced rates, percentages, combine measurements, and draft information have their own scope. They must not enter additive career totals.
- Missing values remain `null`; an observed zero remains zero. Human-readable numbers use at most two fractional digits. Heights are feet and inches, not decimal feet mislabeled as feet.
- Source identifiers are opaque strings. Native GSIS IDs, unambiguous aliases, and documented fallback IDs must resolve through the same public route contract. Historical local IDs are not official league identifiers.
- Season selection must disclose a fallback when an entity exists but has no record for the requested year. A fallback must never be presented as data from the requested year.
- Position filters affect presentation. The raw warehouse retains actual out-of-position observations for analysis.
- Source attribution is retained with its underlying observations and displayed centrally on **Data sources** (`/sources`). Provider names do not clutter statistic labels or individual profiles. Agreement between NFLverse datasets derived from the same original feed is a consistency check, not independent verification.

### Why alternative releases are not blindly combined

An audit of the 2026-10-31 inventory found all 134,470 legacy offensive weekly keys and all 13,300 legacy kicking weekly keys in the canonical weekly statistics. Those releases add no missing player/week identities. A legacy combined release had 71 unmatched keys, including 69 attributed to a different Mike Edwards identifier: the older release used the identifier of an offensive lineman for the safety's observations. The canonical release uses the safety's identifier. Unioning those rows would duplicate observations and assign defensive production to the wrong person.

The serving model therefore preserves canonical weekly identity corrections, uses compatible supplemental sources for missing biography and additional observations, and retains alternative releases privately for audit. Matching names alone is not enough to merge players. Inspect `nflverse_meta.source_usage`, identity conflicts, biography provenance, enrichment ambiguities, and coverage audits for the current publication's decisions.

## Reading efficiently

Use the smallest query for the view: paginated players for search, team metadata for a team label, directory data for schedules, and a profile only for its detail page. Keep database aggregation and reconciliation out of browser components. Do not serialize an entire player or game history when a chart only needs labels, IDs, and metric values.

The PostgreSQL endpoint is a thin server-side transport. Pool reuse avoids reconnecting for every query; the pool is a connection resource, not durable application state. One checked-out connection owns an entire read transaction so related records come from one database snapshot. `pg` queues operations on that connection, so `Promise.all` cannot parallelize its SQL. Independent page reads may run concurrently on separate checkouts. Client query timeouts are used because the endpoint does not support PostgreSQL `statement_timeout`.

Next Cache Components cache successful projections under validated, normalized inputs. The cache can be evicted or cold on a new function instance; the warehouse remains authoritative. Production cache expiry and authenticated tag invalidation control freshness. Loading boundaries stream the page shell while data is pending; chart code is loaded only where needed.

DuckDB-WASM was considered. It runs a database engine in the browser and is useful for local/offline analysis. These pages require small, centrally governed query results, so the existing server-only PostgreSQL path avoids adding an engine download and client database authentication. Revisit WASM for a distinct offline analysis feature, using an explicitly scoped public dataset.

### Images and DuckLake

MotherDuck supports DuckLake for analytical tables backed by Parquet and a catalog. This app has no requirement for an open table format or customer-owned bucket, so native MotherDuck remains the serving store. Published NFLverse files and other analytical records already reside in the warehouse.

MotherDuck can store image BLOBs for analytical uses such as Dives, but its documentation explicitly recommends a web server or CDN for efficient image delivery. DuckLake is not a public media CDN. Moving every headshot into a database would add a database query and binary transfer to image requests without improving this website's delivery path. Image URLs and identity metadata remain in MotherDuck; images use Next.js's image optimizer and cache, restricted to the known provider hosts and paths. Branding is packaged with the application. No new storage service or image corpus duplication is needed.

The centralized attribution page reads a small grouped source inventory, not the player population. Game detail pages render the full bounded play-by-play on the server; client charts receive only the series they use. Lucide icons use static named imports, which the installed Next.js version optimizes automatically. Native React View Transitions preserve navigation continuity and honor reduced-motion preferences.

## Loading efficiently and safely

Acquisition downloads changed published files in batches and retains Parquet. The native DuckDB client performs bulk CTAS into temporary MotherDuck tables; no row-by-row application inserts or browser uploads are used. Large immutable raw tables use 50,000-row bulk inserts after checking their physical row-ID range, avoiding one very large transfer for all historical play-by-play. Named source columns called `rowid` are treated as data, never as pagination cursors.

Versioned source fingerprints allow unchanged raw tables to remain in MotherDuck after their existence and counts are verified. Changed raw tables, serving models, and metadata are uploaded; older receipts without fingerprints trigger a complete upload. Persisted source paths are relative so lineage remains valid across developer machines and CI.

Validation precedes the transaction that replaces the changed tables. The publication fence is checked again inside that transaction, and all table counts—including reused raw tables—are checked before commit. Source fingerprints and an immutable local receipt prevent partial refreshes from becoming visible. Raw tables are treated as immutable publication outputs; manual edits require a fresh publication, not an assumption that a matching row count proves unchanged content.

The local model pins a MotherDuck-supported DuckDB version. Do not upgrade it merely because DuckDB's latest documentation defaults to a newer version. Query plans and measured payload sizes should guide tuning; connection counts and thread counts are not universal performance settings.

## Reference documentation

- [MotherDuck with Vercel](https://motherduck.com/docs/integrations/web-development/vercel/)
- [MotherDuck PostgreSQL endpoint](https://motherduck.com/docs/sql-reference/postgres-endpoint/)
- [Loading via the PostgreSQL endpoint](https://motherduck.com/docs/key-tasks/loading-data-into-motherduck/loading-data-via-postgres-endpoint/)
- [DuckDB 1.5 workload tuning](https://duckdb.org/docs/1.5/guides/performance/how_to_tune_workloads.html)
- [DuckDB-WASM](https://duckdb.org/docs/stable/clients/wasm/overview.html)
- [MotherDuck DuckLake](https://motherduck.com/docs/integrations/file-formats/ducklake/)
- [MotherDuck image storage and delivery guidance](https://motherduck.com/docs/key-tasks/dives/loading-images/)
- [NFLreadpy source families](https://nflreadpy.nflverse.com/api/load_functions/)
- [NFLverse availability and update schedules](https://nflreadr.nflverse.com/articles/nflverse_data_schedule.html)

For Next.js implementation details, use the documentation shipped in `node_modules/next/dist/docs/` for the installed version, especially `use-cache`, server/client boundaries, and Cache Components. Operational commands and recovery are in [scripts/README.md](scripts/README.md).
