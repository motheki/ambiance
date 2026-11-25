/** College football operator entry point. Importing this module performs no
 * auth or remote I/O. Mirrors scripts/convex/refresh.ts: explicit deployment,
 * explicit season range, dry run by default, confirmed writes. */
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { adminClient } from "./client";
import { OperatorError } from "./usage";
import { internal } from "../../convex/_generated/api";
import { MIN_CFB_SEASON } from "../../src/lib/cfb/season";
import type { RefreshResult } from "../../convex/cfb/publish";

export const HELP = `Usage: data:cfb --deployment <exact-name> --from <year> [--to <year>] [mode]
Modes (exclusive): --dry-run (default), --status, --write
  --dry-run: download and model each season, report documents and bytes; no writes.
  --status: read the published generation of each season; no upstream downloads.
  --write --confirm-deployment <name>: refresh/publish once per season.
  Production writes also require --confirm-production-write <name>.
Years: ${MIN_CFB_SEASON} (first season with ESPN box scores) through the current UTC year.
  --to defaults to --from.
  --continue-on-error  record failed seasons and continue; exit nonzero if ANY fail
  Without this flag, stop at the first failure. No automatic retries in either mode.
Each season is published atomically as a new generation; a season whose modeled
content is unchanged is a no-op, so rerunning the same range is safe.
--help prints this text without authentication or remote access.`;

export type CfbOperatorOptions = {
  deployment: string;
  from: number;
  to: number;
  mode: "dry-run" | "status" | "write";
  confirmDeployment?: string;
  confirmProductionWrite?: string;
  continueOnError: boolean;
};
export type CfbOperatorSession = {
  deployment: string;
  url: string;
  type: string;
  refresh(args: { season: number; dryRun: boolean }): Promise<RefreshResult>;
  status(season: number): Promise<unknown>;
};
export type CfbOperatorDependencies = {
  connect(deployment: string): Promise<CfbOperatorSession>;
  now(): number;
  emit(value: unknown): void;
};

function year(raw: string | undefined, fallback: number) {
  if (raw === undefined) return fallback;
  if (!/^[1-9]\d{3}$/.test(raw)) throw new OperatorError("INVALID_NUMERIC_OPTION");
  return Number(raw);
}
function validateOptions(options: CfbOperatorOptions, now: Date) {
  if (
    !/^[a-z]+-[a-z]+-\d+$/.test(options.deployment) ||
    !["dry-run", "status", "write"].includes(options.mode) ||
    !Number.isSafeInteger(options.from) ||
    !Number.isSafeInteger(options.to) ||
    options.from < MIN_CFB_SEASON ||
    options.to > now.getUTCFullYear() ||
    options.from > options.to
  )
    throw new OperatorError("INVALID_OPERATOR_TARGET_OR_RANGE");
  if (options.mode === "write" && options.confirmDeployment !== options.deployment)
    throw new OperatorError("WRITE_REQUIRES_MATCHING_CONFIRM_DEPLOYMENT");
}
export function parseCfbArgs(args: string[], now = new Date()): CfbOperatorOptions | null {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        deployment: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        "confirm-deployment": { type: "string" },
        "confirm-production-write": { type: "string" },
        status: { type: "boolean" },
        "dry-run": { type: "boolean" },
        write: { type: "boolean" },
        help: { type: "boolean" },
        "continue-on-error": { type: "boolean" },
      },
    }));
  } catch {
    throw new OperatorError("INVALID_ARGUMENTS: use --help");
  }
  if (values.help) return null;
  const modes = (["status", "dry-run", "write"] as const).filter((mode) => values[mode]);
  if (modes.length > 1) throw new OperatorError("MODES_ARE_EXCLUSIVE");
  const from = year(values.from, Number.NaN);
  const options: CfbOperatorOptions = {
    deployment: values.deployment ?? "",
    from,
    to: year(values.to, from),
    mode: modes[0] ?? "dry-run",
    confirmDeployment: values["confirm-deployment"],
    confirmProductionWrite: values["confirm-production-write"],
    continueOnError: values["continue-on-error"] ?? false,
  };
  validateOptions(options, now);
  return options;
}

async function remote<T>(code: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch {
    // Never expose raw server, auth or transport errors.
    throw new OperatorError(code);
  }
}
const RESULT_NUMBERS = [
  "teams",
  "players",
  "games",
  "boxes",
  "documents",
  "bytes",
  "fbsGames",
  "fbsBoxScoreGames",
] as const;
/** Echo only the validated, public fields of a refresh result. */
function observation(raw: RefreshResult, season: number, dryRun: boolean) {
  const result = raw as Record<string, unknown> | null;
  if (
    !result ||
    typeof result !== "object" ||
    result.season !== season ||
    !(dryRun ? ["planned"] : ["published", "noop"]).includes(result.outcome as string) ||
    typeof result.fingerprint !== "string" ||
    !/^[a-f0-9]{64}$/.test(result.fingerprint) ||
    (result.generation !== null && typeof result.generation !== "string") ||
    (!dryRun && !result.generation) ||
    (result.poll !== null && typeof result.poll !== "string") ||
    RESULT_NUMBERS.some((key) => !Number.isSafeInteger(result[key]) || (result[key] as number) < 0)
  )
    throw new OperatorError("INVALID_REFRESH_RESULT");
  return {
    season,
    outcome: raw.outcome,
    generation: raw.generation,
    fingerprint: raw.fingerprint,
    poll: raw.poll,
    ...(Object.fromEntries(RESULT_NUMBERS.map((key) => [key, raw[key]])) as Record<
      (typeof RESULT_NUMBERS)[number],
      number
    >),
  };
}
function safeStatus(raw: unknown) {
  const status = raw as {
    checkedAt?: unknown;
    active?: Record<string, unknown> | null;
    writing?: unknown;
  };
  if (!status || typeof status !== "object") throw new OperatorError("INVALID_STATUS_RESULT");
  const scalar = (value: unknown) =>
    value === null || ["string", "number"].includes(typeof value) ? value : undefined;
  return {
    checkedAt: scalar(status.checkedAt) ?? null,
    active: status.active
      ? Object.fromEntries(
          [
            "generation",
            "state",
            "fingerprint",
            "startedAt",
            "finishedAt",
            "teams",
            "players",
            "games",
            "boxes",
            "bytes",
          ].map((key) => [key, scalar(status.active![key])]),
        )
      : null,
    writing: Array.isArray(status.writing) ? status.writing.length : 0,
  };
}

/** One awaited refresh per season, in order. */
export async function runCfbOperator(options: CfbOperatorOptions, deps: CfbOperatorDependencies) {
  validateOptions(options, new Date(deps.now()));
  const session = await remote("AUTHORIZATION_FAILED", () => deps.connect(options.deployment));
  if (
    session.deployment !== options.deployment ||
    session.url !== `https://${options.deployment}.convex.cloud` ||
    (session.type !== "prod" && session.type !== "dev")
  )
    throw new OperatorError("TARGET_MISMATCH");
  if (
    options.mode === "write" &&
    session.type === "prod" &&
    options.confirmProductionWrite !== options.deployment
  )
    throw new OperatorError("PRODUCTION_WRITE_REQUIRES_MATCHING_CONFIRMATION");
  deps.emit({
    target: `${session.type}:${session.deployment}`,
    mode: options.mode,
    seasons: [options.from, options.to],
  });
  const failed: number[] = [];
  let attempted = 0;
  for (let season = options.from; season <= options.to; season++) {
    attempted++;
    try {
      if (options.mode === "status") {
        const status = safeStatus(await remote("STATUS_READ_FAILED", () => session.status(season)));
        deps.emit({ season, status });
      } else {
        const dryRun = options.mode !== "write";
        const result = observation(
          await remote("REFRESH_FAILED", () => session.refresh({ season, dryRun })),
          season,
          dryRun,
        );
        deps.emit({ season, result });
      }
    } catch (error) {
      failed.push(season);
      deps.emit({
        season,
        outcome: "failed",
        error: error instanceof OperatorError ? error.message : "SEASON_FAILED",
      });
      if (!options.continueOnError) break;
    }
  }
  const total = options.to - options.from + 1;
  const summary = {
    mode: options.mode,
    from: options.from,
    to: options.to,
    attempted,
    succeeded: attempted - failed.length,
    failed,
    unattempted: total - attempted,
    complete: failed.length === 0 && attempted === total,
  };
  deps.emit({ summary });
  if (failed.length) throw new OperatorError(`SEASONS_FAILED: ${failed.join(",")}`);
  return summary;
}

/** Pure adapter from the admin client to the two functions the operator uses. */
export function createCfbSession({
  client,
  deployment,
  url,
  type,
}: Awaited<ReturnType<typeof adminClient>>): CfbOperatorSession {
  return {
    deployment,
    url,
    type,
    refresh: (args) => client.action(internal.cfb.ingest.refreshSeason, args),
    status: (season) => client.query(internal.cfb.store.status, { season }),
  };
}

export async function main(
  args = process.argv.slice(2),
  deps: CfbOperatorDependencies = {
    now: Date.now,
    emit: (value) => console.log(typeof value === "string" ? value : JSON.stringify(value)),
    connect: async (deployment) => createCfbSession(await adminClient(deployment)),
  },
) {
  const options = parseCfbArgs(args, new Date(deps.now()));
  if (!options) {
    deps.emit(HELP);
    return;
  }
  return runCfbOperator(options, deps);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof OperatorError
        ? error.message
        : "OPERATOR_FAILED: no automatic retry; inspect the target and rerun the range",
    );
    process.exitCode = 1;
  });
}
