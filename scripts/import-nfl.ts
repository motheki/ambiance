#!/usr/bin/env -S npx tsx
/** Admin CLI; offline dry-run by default. Only writes public my_db.nfl tables.
 *   node --import tsx scripts/import-nfl.ts --dry-run
 *   node --env-file=.env.local --import tsx scripts/import-nfl.ts --apply --confirm-database my_db
 * Optional --seasons 2025,2026 (default). No credentials are printed.
 * Uses the existing AMBIANCE_MOTHERDUCK_* server configuration, verified TLS/pg.
 * Raw/staging/analytics snapshots are native; source URLs are allowlisted.
 * Dataset is an adaptation of NFLverse CC-BY-4.0 data, supplied as-is without
 * warranty. Logos/headshots remain third-party property; no NFL endorsement.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { connectionConfig, type Environment } from "../src/lib/motherduck";
import { createNflStore } from "../src/lib/nfl-store";
import {
  NFL_APP_SEASONS,
  NflError,
  nflLoadPlan,
  validateNflSeason,
} from "../src/lib/nflread";

export function parseNflImportArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      apply: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      "confirm-database": { type: "string" },
      seasons: { type: "string", default: NFL_APP_SEASONS.join(",") },
      help: { type: "boolean", default: false },
    },
  });
  if (values.apply && values["dry-run"])
    throw new NflError("INVALID_IMPORT", 400);
  if (!/^\d{4}(,\d{4})?$/.test(values.seasons))
    throw new NflError("INVALID_IMPORT", 400);
  const seasons = values.seasons
    .split(",")
    .map((s) => validateNflSeason(Number(s)));
  if (
    new Set(seasons).size !== seasons.length ||
    (values.apply && values["confirm-database"] !== "my_db")
  )
    throw new NflError("INVALID_IMPORT", 400);
  return { ...values, seasons };
}
export async function main(
  args = process.argv.slice(2),
  environment: Environment = process.env,
): Promise<void> {
  const options = parseNflImportArgs(args);
  if (options.help) {
    console.log(
      "Usage: node --import tsx scripts/import-nfl.ts [--seasons 2025,2026] [--dry-run | --apply --confirm-database my_db]",
    );
    return;
  }
  if (!options.apply) {
    const plans = [
      nflLoadPlan("players"),
      nflLoadPlan("teams"),
      ...options.seasons.flatMap((season) => [
        nflLoadPlan("rosters", { season }),
        nflLoadPlan("schedules", { season }),
        nflLoadPlan("player_stats", { season, summaryLevel: "reg" }),
      ]),
    ];
    console.log(
      JSON.stringify(
        {
          mode: "offline-dry-run",
          database: "my_db",
          schema: "nfl",
          seasons: options.seasons,
          sources: plans.map((p) => ({
            name: p.name,
            season: p.season,
            url: p.url,
          })),
          note: "Validated catalog only; no network/database connections or writes. Availability and schemas checked during apply.",
        },
        null,
        2,
      ),
    );
    return;
  }
  if (connectionConfig(environment).database !== "my_db")
    throw new NflError("INVALID_IMPORT", 400);
  console.log(
    "Target: my_db.nfl; additive native tables, transactional public NFLverse publication.",
  );
  console.log(
    JSON.stringify(
      await createNflStore({ environment }).importSeasons(options.seasons),
      null,
      2,
    ),
  );
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof NflError
        ? `${error.code}: ${error.message}`
        : "NFL import failed. Check arguments and server configuration.",
    );
    process.exitCode = 1;
  });
}
