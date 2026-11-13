# Convex operations

Convex actions fetch public NFLverse Parquet directly, decode selected columns in memory and build validated native documents. Public queries read only active per-season generations. See [the architecture](../ARCHITECTURE.md) for source scope and modeling rules.

## Deployment and initial population

No live deployment or refresh has been performed as part of these changes.

1. Select the intended deployment and deploy the backend functions and schema.
2. Refresh every season that deployment should serve, using the explicit commands below.
3. Check each season's status and inspect its player, team, game and question results before relying on it.
4. Point the web app's `NEXT_PUBLIC_CONVEX_URL` at that deployment.

Existing stored blobs are neither automatically migrated nor deleted. The native query path does not read them. Cleanup of failed/retired native generations does not remove those older objects. New development or preview deployments need their own data; they do not inherit another deployment's seasons.

## Authentication and commands

Use a private `CONVEX_DEPLOY_KEY` matching the named deployment, or a saved Convex CLI login authorized for the configured project. The CLI validates the destination before calling internal functions and prints the target type and name, never the key. It reads shell credentials, not `.env.local` automatically.

Replace `NAME` with the exact deployment name:

```sh
# Read-only generation status:
bun run data:refresh --deployment NAME --from 2024 --to 2025 --status

# Refresh one season:
bun run data:refresh --deployment NAME --from 2024 --confirm-deployment NAME

# Refresh an inclusive historical range:
bun run data:refresh --deployment NAME --from 2020 --to 2024 --confirm-deployment NAME
```

`--deployment` and `--from` are required. `--to` defaults to `--from`; years must be ordered and between 1920 and the current UTC year. Writes require an exact `--confirm-deployment` match. `--status` needs no write confirmation but still requires operator authentication.

Status returns the active generation ID and the latest generation record, including state, expected/written counts, metadata and errors. The latest attempt may be failed while an older generation remains active.

## Refresh and recovery

- Each season is fetched, modeled and activated independently. Range commands stop on the first error; earlier successful seasons remain active and untouched seasons are preserved.
- Required source failures, schema changes, validation failures or resource limits stop activation. A failure before activation leaves the previous active data readable.
- A newer request for the same season supersedes its pending refresh. Avoid overlapping manual runs with each other or the daily refresh.
- Failed and retired native rows are removed by bounded scheduled cleanup. Active data is protected; retired generations are not a retained rollback history. Abandoned running generations fail after 15 minutes.
- After an interrupted command, inspect `--status` before retrying. Resolve the source or validation error first. A retry starts a new generation from upstream; it does not resume the previous CLI run.

These bounds protect action memory and database reads/writes; they do not guarantee that every historical source fits. Keep capacity for the active and pending generations during refresh. Live source/model checks passed for 1920, 2024 and 2025 with mocked writes, not a deployed database. The inspected 1999 weekly release has nonzero rows without team attribution; that refresh fails before domain writes rather than guessing attribution. Resolve the upstream records before retrying that season.

## Schedule and web freshness

The Convex cron runs daily at **10:17 UTC**. It refreshes the current football season, using the previous calendar year during January and February. It does not backfill history. Scheduled work only exists after the backend is deployed.

Data is a snapshot, not a live score feed. Ordinary web views expire within 15 minutes, search within five minutes and source metadata within one hour. Authenticated `POST /api/nfl/revalidate` expires the shared cache tag when needed; refresh does not invoke it automatically.

NGS/PFR enrichment, snap counts, draft and combine data are not yet ingested and remain unknown. Named career queries cover available active seasons; unnamed career leaderboards are unsupported. Offline tests do not establish live source availability, production coverage or successful deployment.
