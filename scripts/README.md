# Football operator commands

**Ingestion is paused.** See the [release/data hold](../README.md#status-finish-code-pause-ingestion). These TypeScript tools implement a direct ESPN adapter; they do not establish permission to use it. No NFLverse/GitHub dataset fallback or access-control bypass is supported.

## Offline planning

```sh
bun run data:refresh --help
bun run data:refresh --from 2025 --to 2026 --max-games 10 --resume --dry-run
bun scripts/football-backfill.ts --dry-run
```

Dry-run is the default: validates options and prints a plan without upstream requests, database connections or writes. The backfill wrapper defaults to 1922 through the current year minus two with `--resume`; indexed years do not guarantee historical summaries, rosters or plays.

## Future authorized operation only

The data owner must obtain approved source permission and coordinate the target/writer before enabling any import. No apply command should be run during the hold.

- CLI writes require `--apply --confirm-database my_db` plus server credentials targeting `my_db`. `FOOTBALL_IMPORT_ENABLED=false` does **not** block an explicitly applied CLI command.
- `--from`/`--to` select years; `--max-games` bounds each invocation to 1–50 game attempts (default 10). `--season-types` accepts `1` (PRE), `2` (REG), `3` (POST).
- `--resume` uses persisted checkpoints, skipping completed historical scans while current/prior seasons can cycle for corrections. `--recent`, `--rosters`, and `--athlete-stats` opt into bounded enrichment. `--inventory` with apply fetches and persists source metadata; it is not a read-only database inventory.
- Raw observations, parsed facts, analytics, coverage and checkpoints are published in the `football_*` schemas. Writer fencing rejects conflicting publishers. Inspect persisted state before retrying an unknown COMMIT outcome; do not blindly replay it.
- After a successful authorized CLI import, use authenticated `POST /api/nfl/revalidate` to invalidate the serving process's cache, or allow cache expiry (up to 15 minutes). A CLI write cannot directly invalidate another process's Next cache.
- Cron `GET /api/cron/nfl` separately requires a bearer `CRON_SECRET`, `FOOTBALL_IMPORT_ENABLED=true`, and `FOOTBALL_CONFIRM_DATABASE=my_db`. Keep it disabled during the hold. Scheduling/configuration is not proof of execution or deployment.

Credentials belong in the server environment; package commands load dotenvx as described in the root README. Source authorization, env encryption/key rollout, and legacy database inventory/cleanup remain owner responsibilities, not actions performed by these instructions.
