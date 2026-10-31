#!/usr/bin/env bun
/** Offline dry-run by default. No import side effects. See --help. */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { connectionConfig, type Environment } from "../src/lib/motherduck";
import {
  createFootballImporter,
  validateImportOptions,
} from "../src/lib/football/ingest";
import { eventIndexUrl } from "../src/lib/football/espn";
import { NflError } from "../src/lib/nflread";
export function parseNflImportArgs(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      apply: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      "confirm-database": { type: "string" },
      from: { type: "string", default: String(new Date().getUTCFullYear()) },
      to: { type: "string" },
      "max-games": { type: "string", default: "10" },
      resume: { type: "boolean", default: false },
      inventory: { type: "boolean", default: false },
      rosters: { type: "boolean", default: false },
      "athlete-stats": { type: "boolean", default: false },
      recent: { type: "boolean", default: false },
      "season-types": { type: "string", default: "2,3,1" },
      help: { type: "boolean", default: false },
    },
  });
  if (
    (values.apply && values["dry-run"]) ||
    (values.apply && values["confirm-database"] !== "my_db") ||
    !/^\d{4}$/.test(values.from) ||
    (values.to !== undefined && !/^\d{4}$/.test(values.to)) ||
    !/^\d{1,2}$/.test(values["max-games"]) ||
    !/^[123](,[123]){0,2}$/.test(values["season-types"])
  )
    throw new NflError("INVALID_IMPORT", 400);
  const options = validateImportOptions({
    from: Number(values.from),
    to: Number(values.to ?? values.from),
    maxGames: Number(values["max-games"]),
    resume: values.resume,
    inventory: values.inventory,
    rosters: values.rosters,
    athleteStats: values["athlete-stats"],
    recent: values.recent,
    seasonTypes: values["season-types"].split(",").map(Number),
  });
  return { ...values, ...options };
}
export async function main(
  args = process.argv.slice(2),
  environment: Environment = process.env,
) {
  const options = parseNflImportArgs(args);
  if (options.help) {
    console.log(
      "Usage: bun scripts/import-nfl.ts [--from 1922 --to 2026] [--max-games 10] [--season-types 2,3,1] [--resume] [--inventory] [--rosters] [--athlete-stats] [--recent] [--dry-run | --apply --confirm-database my_db]\nCheckpoints live in football_staging and advance atomically with publication. No automatic retry after unknown COMMIT. Dry-run is offline. CLI writes do not invalidate another process's Next cache: call the authenticated /api/nfl/revalidate endpoint after a successful apply (or wait <=15 minutes).",
    );
    return;
  }
  if (!options.apply) {
    console.log(
      JSON.stringify(
        {
          mode: "offline-dry-run",
          database: "my_db",
          schemas: ["football_raw", "football_staging", "football_analytics"],
          ...options,
          sources: [
            eventIndexUrl(options.from, 2),
            eventIndexUrl(options.to, 2),
          ],
          note: "No network/database connections or writes. Index years do not guarantee summaries, plays, or historical rosters. ESPN only; no GitHub datasets, NGS bypass, PFR bypass, or gamebooks.",
        },
        null,
        2,
      ),
    );
    return;
  }
  if (connectionConfig(environment).database !== "my_db")
    throw new NflError("INVALID_IMPORT", 400);
  const result = await createFootballImporter({ environment })(options);
  console.log(
    JSON.stringify({ result, cacheRevalidationRequired: true }, null, 2),
  );
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main().catch(() => {
    console.error(
      "Football import failed. Publication may have an unknown COMMIT outcome; inspect the persisted checkpoint before resuming. No raw driver errors are logged.",
    );
    process.exitCode = 1;
  });
