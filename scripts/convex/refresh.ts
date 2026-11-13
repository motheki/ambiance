/** Operator entry point. Importing this module performs no auth or remote I/O. */
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { adminClient } from "./client";
import { internal } from "../../convex/_generated/api";
import {
  HELP,
  parseOperatorArgs,
  runOperator,
  validateProgressPath,
  type OperatorDependencies,
  type OperatorProgress,
  type OperatorSession,
} from "./operator";
import { OperatorError } from "./usage";

/** Pure adapter: no telemetry dependency or pre-plan before the mutating action. */
export function createOperatorSession({
  client,
  deployment,
  url,
  type,
}: Awaited<ReturnType<typeof adminClient>>): OperatorSession {
  return {
    deployment,
    url,
    type,
    refresh: (args) =>
      client.action(internal.nflverse.refresh.refreshSeason, args),
    status: (season) =>
      client.query(internal.nflverse.storage.status, { season }),
  };
}

/** Data-only receipt, replaced atomically after each attempt. Never used to skip work. */
export async function saveProgress(path: string, progress: OperatorProgress) {
  validateProgressPath(path);
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, `${JSON.stringify(progress, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function main(
  args = process.argv.slice(2),
  deps: OperatorDependencies = {
    now: Date.now,
    emit: (value) =>
      console.log(typeof value === "string" ? value : JSON.stringify(value)),
    connect: async (deployment) =>
      createOperatorSession(await adminClient(deployment)),
    saveProgress,
  },
) {
  const options = parseOperatorArgs(args, new Date(deps.now()));
  if (!options) {
    deps.emit(HELP);
    return;
  }
  return runOperator(options, deps);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof OperatorError
        ? error.message
        : "OPERATOR_FAILED: no automatic retry; inspect target and per-season progress",
    );
    process.exitCode = 1;
  });
}
