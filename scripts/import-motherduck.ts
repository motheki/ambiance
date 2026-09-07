#!/usr/bin/env -S npx tsx
/**
 * Admin-only additive migration + atomic board publication. No public import route.
 * Dependencies: pg (runtime), @types/pg (dev), existing tsx.
 * Server config: AMBIANCE_MOTHERDUCK_TOKEN, AMBIANCE_MOTHERDUCK_HOST,
 * AMBIANCE_MOTHERDUCK_DATABASE. Host must be the verified regional PG endpoint;
 * database must already exist. Uses its dedicated "ambiance" schema, never main.
 *
 * Validate offline (default, no connection or credentials required):
 *   npx tsx scripts/import-motherduck.ts --dry-run
 * Later, only after explicit authorization to write the remote database:
 *   node --env-file=.env.local --import tsx scripts/import-motherduck.ts --apply --confirm-database NAME
 *
 * A read/write service-account token is required; never NEXT_PUBLIC_* or a URL.
 * Existing drafts/snapshots are retained. Publication gives BOARD_CHANGED to old
 * drafts; capability hashes cannot be recovered as secrets. This imports board
 * artifacts, not Convex draft documents or their instance-specific snapshot IDs.
 */
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  connectionConfig,
  createMotherDuck,
  MotherDuckError,
  type Environment,
} from "../src/lib/motherduck";
import {
  MAX_BOARD_BYTES,
  validateBoardImport,
} from "../src/lib/motherduck-validation";

export async function readBoardFile(path: string) {
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(MAX_BOARD_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const result = await file.read(buffer, size, buffer.length - size, null);
      if (!result.bytesRead) break;
      size += result.bytesRead;
    }
    if (size > MAX_BOARD_BYTES)
      throw new MotherDuckError("INVALID_IMPORT", "Board file exceeds 4 MiB.");
    let parsed: unknown;
    try {
      parsed = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(
          buffer.subarray(0, size),
        ),
      );
    } catch {
      throw new MotherDuckError(
        "INVALID_IMPORT",
        "Board file must contain valid UTF-8 JSON.",
      );
    }
    return validateBoardImport(parsed);
  } finally {
    await file.close();
  }
}

export async function main(
  args = process.argv.slice(2),
  environment: Environment = process.env,
): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      file: { type: "string", default: "data/draft/draft-board.json" },
      "dry-run": { type: "boolean", default: false },
      apply: { type: "boolean", default: false },
      "confirm-database": { type: "string" },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(
      "Usage: tsx scripts/import-motherduck.ts [--file PATH] [--dry-run | --apply --confirm-database NAME]\nDefaults to offline validation. Apply creates additive tables in the existing database's ambiance schema and atomically publishes an immutable board snapshot. Never deploys or deletes drafts.",
    );
    return;
  }
  if (values.apply && values["dry-run"])
    throw new MotherDuckError(
      "INVALID_IMPORT",
      "Choose either --apply or --dry-run.",
    );
  const board = await readBoardFile(resolve(values.file));
  if (!values.apply) {
    console.log(
      `Validated ${board.players.length} players; dry run, no database connection or writes.`,
    );
    return;
  }
  const config = connectionConfig(environment);
  if (values["confirm-database"] !== config.database)
    throw new MotherDuckError(
      "INVALID_IMPORT",
      "Apply requires --confirm-database matching AMBIANCE_MOTHERDUCK_DATABASE.",
    );
  console.log(
    `Target: ${config.host} / ${config.database} / ambiance; additive migration and atomic publication.`,
  );
  const snapshotId = await createMotherDuck({ environment }).importBoard(board);
  console.log(
    `Published snapshot ${snapshotId}. Existing drafts retained; older snapshots report BOARD_CHANGED.`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error: unknown) => {
    // Driver and filesystem errors can contain credentials/paths. Do not log them.
    console.error(
      error instanceof MotherDuckError
        ? `${error.code}: ${error.message}`
        : "Import failed. Check arguments, board file, and server configuration.",
    );
    process.exitCode = 1;
  });
}
