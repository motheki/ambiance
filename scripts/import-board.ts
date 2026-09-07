#!/usr/bin/env -S npx tsx
/** Import into an already deployed backend. Never deploys or pushes functions. */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import type { Board, BoardPlayer } from "../src/lib/board-types";
import { League } from "../src/lib/model";
import {
  IMPORT_BATCH_SIZE,
  MAX_BOARD_BYTES,
  MAX_METADATA_BYTES,
  MAX_PLAYER_BYTES,
  MAX_PLAYERS,
  jsonBytes,
} from "../convex/boardStore";

type Environment = Record<string, string | undefined>;

/** Pure target selection: tests must not invoke the CLI or import live data. */
export function resolveImportTarget(options: {
  requested?: string;
  environment?: Environment;
  localEnvironment?: Environment;
  baseEnvironment?: Environment;
  dryRun?: boolean;
  confirmProduction?: string;
}) {
  const {
    environment = {},
    localEnvironment = {},
    baseEnvironment = {},
  } = options;
  const sources = [environment, localEnvironment, baseEnvironment];
  const target =
    options.requested ??
    sources
      .map((source) => source.CONVEX_DEPLOYMENT)
      .find((value) => value !== undefined) ??
    "";
  const match = /^(dev|preview|prod|local|anonymous):([a-z0-9-]+)$/.exec(
    target,
  );
  if (!match)
    throw new Error(
      "Set a classified target (dev/preview/prod/local/anonymous:NAME) or configure CONVEX_DEPLOYMENT.",
    );
  const [, kind, name] = match;
  if (
    sources.some(
      (source) =>
        source.CONVEX_DEPLOYMENT !== undefined &&
        source.CONVEX_DEPLOYMENT !== target,
    )
  )
    throw new Error(
      "Explicit target, process environment, .env.local and .env CONVEX_DEPLOYMENT must agree. Resolve the configuration before importing.",
    );
  // Convex reads both env files and prioritizes these over normal local selection.
  for (const key of [
    "CONVEX_DEPLOY_KEY",
    "CONVEX_DEPLOYMENT_TOKEN",
    "CONVEX_SELF_HOSTED_URL",
    "CONVEX_SELF_HOSTED_ADMIN_KEY",
  ]) {
    if (sources.some((source) => source[key]))
      throw new Error(
        `${key} is set. Remove credential/target overrides before importing to avoid ambiguous targeting.`,
      );
  }
  if (kind === "anonymous" && !name.startsWith("anonymous-"))
    throw new Error(
      "Anonymous deployment names must start with anonymous-, as required by the Convex CLI.",
    );
  const isLocal = kind === "anonymous" || kind === "local";
  if (isLocal && localEnvironment.CONVEX_DEPLOYMENT !== target)
    throw new Error(
      "Anonymous/local imports require an exactly matching CONVEX_DEPLOYMENT in .env.local. Configure the local backend first.",
    );
  if (kind === "prod" && !options.dryRun && options.confirmProduction !== name)
    throw new Error(
      `Production import requires fresh confirmation: --confirm-production ${name}`,
    );
  return {
    target,
    kind,
    name,
    // A named selector takes the cloud lookup path, even for an anonymous name.
    // With no selector, the CLI uses the verified local deployment configuration.
    cliArgs: isLocal ? [] : ["--deployment", name],
  };
}

function fileEnvironment(path: string): Environment {
  return existsSync(path) ? parseEnv(readFileSync(path, "utf8")) : {};
}

function main(): void {
  const { values } = parseArgs({
    options: {
      file: { type: "string", default: "data/draft/draft-board.json" },
      deployment: { type: "string" },
      "confirm-production": { type: "string" },
      "dry-run": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(
      "Usage: npx tsx scripts/import-board.ts [--file PATH] [--deployment dev:NAME|preview:NAME|prod:NAME|local:NAME|anonymous:NAME] [--dry-run]\nDefaults to CONVEX_DEPLOYMENT from the environment or .env.local. Anonymous/local targets require an exact .env.local match and use the local CLI configuration without a named deployment selector.\nProduction also requires --confirm-production NAME. Never deploys.",
    );
    return;
  }
  const { target, kind, name, cliArgs } = resolveImportTarget({
    requested: values.deployment,
    environment: process.env,
    localEnvironment: fileEnvironment(".env.local"),
    baseEnvironment: fileEnvironment(".env"),
    dryRun: values["dry-run"],
    confirmProduction: values["confirm-production"],
  });
  const parsed = JSON.parse(
    readFileSync(resolve(values.file), "utf8"),
  ) as Board;
  const { players, snapshotId: _snapshotId, ...metadata } = parsed;
  void _snapshotId;
  if (
    !Array.isArray(players) ||
    !players.length ||
    players.length > MAX_PLAYERS
  )
    throw new Error("Invalid player count.");
  const league = new League(metadata.league);
  league.validate();
  if (
    metadata.league.rounds !== league.toDict().rounds ||
    metadata.coverage.players !== players.length
  )
    throw new Error("Inconsistent board counts.");
  const seen = new Set<string>();
  const metadataBytes = jsonBytes(metadata);
  if (metadataBytes > MAX_METADATA_BYTES)
    throw new Error("Metadata exceeds document budget.");
  let totalBytes = metadataBytes;
  for (const player of players) {
    if (!player.id || player.id.length > 128 || seen.has(player.id))
      throw new Error("Invalid or duplicate player ID.");
    seen.add(player.id);
    const bytes = jsonBytes(player);
    if (bytes > MAX_PLAYER_BYTES)
      throw new Error("Player exceeds document budget.");
    totalBytes += bytes;
  }
  if (totalBytes > MAX_BOARD_BYTES)
    throw new Error("Board exceeds read budget.");
  console.log(
    `target: ${kind} (${name}); ${players.length} players, ${totalBytes} bytes; ${values["dry-run"] ? "dry run, no writes" : "import only, no deployment"}`,
  );
  if (values["dry-run"]) return;

  function run(functionName: string, args: object): unknown {
    console.log(`target: ${kind} (${name}); running internal ${functionName}`);
    const result = spawnSync(
      "npx",
      [
        "--no-install",
        "convex",
        "run",
        functionName,
        JSON.stringify(args),
        ...cliArgs,
        "--codegen",
        "disable",
        "--typecheck",
        "disable",
      ],
      {
        encoding: "utf8",
        env: { ...process.env, CONVEX_DEPLOYMENT: target },
        stdio: ["ignore", "pipe", "inherit"],
        maxBuffer: 1024 * 1024,
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw new Error(
        `${functionName} failed (exit ${result.status ?? "unknown"}). The previous published board remains intact until publish succeeds.`,
      );
    return result.stdout.trim() ? JSON.parse(result.stdout) : null;
  }
  const snapshotId = run("boardImport:begin", {
    metadata,
    playerCount: players.length,
  });
  if (typeof snapshotId !== "string")
    throw new Error("Import did not return a snapshot ID.");
  console.log(`Staging snapshot ${snapshotId}`);
  // Bound argv size too (not just the Convex batch size), including on macOS.
  let offset = 0;
  while (offset < players.length) {
    const batch: BoardPlayer[] = [];
    let batchBytes = 0;
    while (
      offset + batch.length < players.length &&
      batch.length < IMPORT_BATCH_SIZE
    ) {
      const player = players[offset + batch.length];
      const bytes = jsonBytes(player);
      if (batch.length && batchBytes + bytes > 48 * 1024) break;
      batch.push(player);
      batchBytes += bytes;
    }
    const imported = run("boardImport:append", {
      snapshotId,
      offset,
      players: batch,
    });
    if (imported !== offset + batch.length)
      throw new Error("Unexpected import offset returned.");
    offset += batch.length;
  }
  run("boardImport:publish", { snapshotId });
  console.log(
    `Published snapshot ${snapshotId}. Existing drafts now report BOARD_CHANGED; no private state was overwritten.`,
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
