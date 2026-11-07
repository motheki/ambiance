# Data and application contract

Ambiance separates acquisition, modeling, database publication, server reads, and display. Public requests never call NFL source services or run ingestion.

## Boundaries

| Layer              | Owner                                                        | Contract                                                                       |
| ------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Source acquisition | `scripts/nflverse/catalog.ts`                                | TypeScript NFLreadpy port: published assets, versions, licenses and exclusions |
| Reconciliation     | `scripts/nflverse/refresh.ts` and SQL models                 | Local DuckDB staging, identity aliases, coverage and validation receipt        |
| Export/publication | `scripts/convex/export.ts`, `load.ts`, `convex/migration.ts` | Bounded compressed views, resumable verified batches and atomic active pointer |
| Queries            | `convex/football.ts`, `convex/questions.ts`                  | Indexed, bounded projections and deterministic statistical questions           |
| Server adapter     | `src/lib/convex-store.ts`                                    | Public Convex HTTP queries; no admin credentials in request handling           |
| Next cache         | `src/lib/nfl-server.ts`                                      | Validated arguments, bounded freshness and shared `football` invalidation tag  |
| Presentation       | Server pages and `src/components/nfl-*`                      | Position-aware metrics, explicit unavailable values and small chart datasets   |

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

Convex is the authoritative serving database. An immutable publication contains compressed JSON read models, a name search index, unambiguous aliases and metadata. Queries select the active publication and use compound indexes to fetch bounded views. All arguments and return values have validators. Public functions expose only projected football data; import, archive and cleanup functions are internal and require operator credentials.

Compression keeps the existing analytical model within practical document storage sizes without duplicating wide statistical indexes. Individual gzip payloads are capped at 900 KB and decode to at most 8 MiB. The exporter computes season, career and team observations; Convex evaluates the parsed question, qualification, per-game values, ties and named-player selection. Arbitrary SQL and request-driven ingestion are impossible.

Next Cache Components cache successful projections under normalized arguments. Cache expiry and authenticated tag invalidation control freshness. A cold function reads Convex; RAM and filesystem state are never authoritative. Browser code receives serializable records and never contains deployment credentials or a DuckDB engine.

Image URLs remain part of the projections. Images use Next.js's optimizer and cache, restricted to known provider hosts and paths. Branding is packaged with the application.

The centralized attribution page reads a small grouped source inventory, not the player population. Game detail pages render the full bounded play-by-play on the server; client charts receive only the series they use. Lucide icons use static named imports, which the installed Next.js version optimizes automatically. Native React View Transitions preserve navigation continuity and honor reduced-motion preferences.

## Loading efficiently and safely

TypeScript discovers published Parquet/CSV assets. Native DuckDB builds and validates temporary local staging tables, then publishes the local warehouse transactionally. Source fingerprints allow unchanged inputs to be reused. A second discovery rejects upstream changes during the build. This heavy job runs in GitHub Actions because analytical imports exceed Convex/Vercel function resource limits.

The exporter preserves the existing app contract, nulls, aliases, REG/POST separation and license-filtered projections. Its manifest records counts and the original warehouse SHA-256. The initial full source archive is stored privately in ordered, hash-checked Convex file chunks; raw licensed/unverified datasets never enter public queries.

Convex batches are deterministic and resumable. The server validates compressed sizes and hashes, rejects duplicate keys and refuses changes to active publications. Publication checks batch continuity and counts before changing the active pointer in one mutation. Parity verification compares every season and representative detail/question results with the source warehouse. Only after verification can old serving views be pruned; cleanup cannot remove active data or source archives. Refreshes require temporary storage for both publications.

The original `nfl-store.ts`, `nfl-question.ts` SQL adapter and MotherDuck client remain offline parity/recovery tools. The application adapters and current refresh workflow do not import or require MotherDuck.

Operational commands, destinations and recovery are documented in [scripts/CONVEX.md](scripts/CONVEX.md).

For Next.js implementation details, use the documentation shipped in `node_modules/next/dist/docs/` for the installed version, especially `use-cache`, server/client boundaries, and Cache Components. Operational commands and recovery are in [scripts/README.md](scripts/README.md).
