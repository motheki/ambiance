import { parseArgs } from "node:util";
import {
  defaultRetention,
  retainPlays,
  type Retention,
} from "../../convex/compact";
import type { Infer } from "convex/values";
import type { refreshResult } from "../../convex/compact";
import { OperatorError } from "./usage";

export const HELP = `Usage: data:refresh --deployment <exact-name> --from <year> [--to <year>] [mode]
Modes (exclusive): --dry-run (default), --status, --write
  --dry-run: plan only, no publication; still consumes reads/compute.
  --status: query published/latest season status only; no upstream downloads.
  --write --confirm-deployment <name>: refresh/publish once per season.
  Production writes also require --confirm-production-write <name>.
Years: 1920 through the current UTC year, inclusive; no season-count cap.
  --to defaults to --from. Full history requires explicit --from 1920 --to <year>.
Retention defaults to all history using the backend's defaultRetention policy.
  --retention-current-season <year>  default current NFL season (Jan/Feb: prior year)
  --retention-completed-seasons <n>  default current season minus 1920
  --continue-on-error  record failed seasons and continue; exit nonzero if ANY fail
  Without this flag, stop at the first failure. No automatic retries in either mode.
  --progress-file .tmp/<path>.json  optional atomic local progress/results snapshot
Resume by rerunning the same explicit range and flags: the backend checks published
source checkpoints and returns noop for unchanged upstream data without downloading
it again. Local progress is informational, never authority to skip a season.
Writes do not pre-plan or download twice. No financial ceilings, budget-check,
usage credentials, ledger gates, or mandatory telemetry. Paid usage can incur costs.
No deploys, limit changes, background jobs, or daily-job configuration.
--help prints this text without authentication or remote access.`;

export type OperatorOptions = {
  deployment: string;
  from: number;
  to: number;
  mode: "dry-run" | "status" | "write";
  confirmDeployment?: string;
  confirmProductionWrite?: string;
  retention: Retention;
  continueOnError: boolean;
  progressFile?: string;
};
function numberOption(raw: string | undefined, fallback: number) {
  if (raw === undefined) return fallback;
  if (!/^(?:0|[1-9]\d*)$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw new OperatorError("INVALID_NUMERIC_OPTION");
  return Number(raw);
}
export function validateProgressPath(path: string) {
  // Keep optional data artifacts out of tracked files, credentials and argv logs.
  if (
    !/^\.tmp\/(?:[\w.-]+\/)*[\w.-]+\.json$/.test(path) ||
    path.split("/").some((part) => part === "." || part === "..")
  )
    throw new OperatorError("PROGRESS_FILE_MUST_BE_JSON_UNDER_TMP");
}
function validateOptions(options: OperatorOptions, now: Date) {
  const year = now.getUTCFullYear();
  if (
    !Number.isInteger(year) ||
    !/^[a-z]+-[a-z]+-\d+$/.test(options.deployment) ||
    !["dry-run", "status", "write"].includes(options.mode) ||
    !Number.isSafeInteger(options.from) ||
    !Number.isSafeInteger(options.to) ||
    options.from < 1920 ||
    options.to > year ||
    options.from > options.to ||
    typeof options.continueOnError !== "boolean"
  )
    throw new OperatorError("INVALID_OPERATOR_TARGET_OR_RANGE");
  try {
    retainPlays(options.from, options.retention);
  } catch {
    throw new OperatorError("INVALID_RETENTION");
  }
  if (options.progressFile !== undefined)
    validateProgressPath(options.progressFile);
  if (
    options.mode === "write" &&
    options.confirmDeployment !== options.deployment
  )
    throw new OperatorError("WRITE_REQUIRES_MATCHING_CONFIRM_DEPLOYMENT");
}
export function parseOperatorArgs(
  args: string[],
  now = new Date(),
): OperatorOptions | null {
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
        "retention-current-season": { type: "string" },
        "retention-completed-seasons": { type: "string" },
        "continue-on-error": { type: "boolean" },
        "progress-file": { type: "string" },
      },
    }));
  } catch {
    throw new OperatorError("INVALID_ARGUMENTS: use --help");
  }
  if (values.help) return null;
  const modes = (["status", "dry-run", "write"] as const).filter(
    (mode) => values[mode],
  );
  if (modes.length > 1) throw new OperatorError("MODES_ARE_EXCLUSIVE");
  const currentSeason = numberOption(
    values["retention-current-season"],
    defaultRetention(now).currentSeason,
  );
  const from = numberOption(values.from, NaN);
  const options: OperatorOptions = {
    deployment: values.deployment ?? "",
    from,
    to: numberOption(values.to, from),
    mode: modes[0] ?? "dry-run",
    retention: {
      currentSeason,
      completedSeasons: numberOption(
        values["retention-completed-seasons"],
        currentSeason - 1920,
      ),
    },
    continueOnError: values["continue-on-error"] ?? false,
    progressFile: values["progress-file"],
    confirmDeployment: values["confirm-deployment"],
    confirmProductionWrite: values["confirm-production-write"],
  };
  validateOptions(options, now);
  return options;
}

export type RefreshArgs = {
  deployment: string;
  season: number;
  dryRun: boolean;
  retention: Retention;
};
export type RefreshResult = Infer<typeof refreshResult>;
export type OperatorSession = {
  deployment: string;
  url: string;
  type: string;
  refresh(args: RefreshArgs): Promise<RefreshResult>;
  status(season: number): Promise<unknown>;
};
// Compatibility admission fields are deliberately not an operator policy or output.
export type RefreshObservation = Omit<RefreshResult, "admitted" | "violations">;
export type SeasonProgress = {
  season: number;
  outcome: "running" | "read" | "failed" | RefreshObservation["outcome"];
  error?: string;
  result?: RefreshObservation;
};
export type OperatorProgress = {
  version: 1;
  deployment: string;
  mode: OperatorOptions["mode"];
  from: number;
  to: number;
  retention: Retention;
  startedAt: number;
  updatedAt: number;
  state: "running" | "failed" | "complete";
  seasons: SeasonProgress[];
};
export type OperatorDependencies = {
  connect(deployment: string): Promise<OperatorSession>;
  now(): number;
  emit(value: unknown): void;
  saveProgress?(path: string, progress: OperatorProgress): Promise<void>;
};
async function remote<T>(code: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch {
    throw new OperatorError(code);
  } // Never expose raw server/auth/transport errors, even for failed seasons.
}
function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function scalarFields(value: Record<string, unknown>, keys: string[]) {
  return Object.fromEntries(
    keys
      .filter(
        (key) =>
          value[key] === null ||
          ["string", "number", "boolean"].includes(typeof value[key]),
      )
      .map((key) => [key, value[key]]),
  );
}
function safeStatus(raw: unknown) {
  const status = record(raw);
  if (!status) throw new OperatorError("INVALID_STATUS_RESULT");
  const latest = record(status.latest);
  return {
    ...scalarFields(status, [
      "active",
      "root",
      "fingerprint",
      "storedBytes",
      "globalBytes",
      "pending",
    ]),
    // No cursorSecret, raw errors, pendingSource or arbitrary nested backend data.
    latest: latest
      ? scalarFields(latest, [
          "_id",
          "_creationTime",
          "season",
          "state",
          "startedAt",
          "finishedAt",
          "nextBatch",
          "leaseUntil",
          "writtenObjects",
          "retiredObjects",
          "writtenBytes",
        ])
      : null,
  };
}
const estimateKeys = [
  "objects",
  "changedObjects",
  "reusedObjects",
  "removedObjects",
  "jsonBytes",
  "nativeIndexBytes",
  "writeBytes",
  "seasonPeakBytes",
  "globalPeakBytes",
] as const;
function observation(
  raw: RefreshResult,
  args: RefreshArgs,
): RefreshObservation {
  const result = record(raw);
  const estimate = record(result?.estimate);
  if (
    !result ||
    result.season !== args.season ||
    !(args.dryRun ? ["planned", "noop"] : ["published", "noop"]).includes(
      result.outcome as string,
    ) ||
    typeof result.fingerprint !== "string" ||
    !result.fingerprint ||
    (result.generation !== null && typeof result.generation !== "string") ||
    (result.outcome !== "planned" && !result.generation) ||
    result.playDetailRetained !== retainPlays(args.season, args.retention) ||
    !estimate ||
    estimateKeys.some(
      (key) =>
        !Number.isSafeInteger(estimate[key]) || (estimate[key] as number) < 0,
    )
  )
    throw new OperatorError("INVALID_REFRESH_RESULT");
  // These are observations, not storage, financial or admission ceilings.
  return {
    season: raw.season,
    generation: raw.generation,
    outcome: raw.outcome,
    fingerprint: raw.fingerprint,
    playDetailRetained: raw.playDetailRetained,
    estimate: Object.fromEntries(
      estimateKeys.map((key) => [key, estimate[key]]),
    ) as RefreshObservation["estimate"],
  };
}

/** One awaited refresh per season. Backend checkpoints, not local receipts, govern resume. */
export async function runOperator(
  options: OperatorOptions,
  deps: OperatorDependencies,
) {
  validateOptions(options, new Date(deps.now()));
  if (options.progressFile && !deps.saveProgress)
    throw new OperatorError("PROGRESS_WRITER_REQUIRED");
  const session = await remote("AUTHORIZATION_FAILED", () =>
    deps.connect(options.deployment),
  );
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
    retention: options.retention,
  });
  const progress: OperatorProgress = {
    version: 1,
    deployment: options.deployment,
    mode: options.mode,
    from: options.from,
    to: options.to,
    retention: { ...options.retention },
    startedAt: deps.now(),
    updatedAt: deps.now(),
    state: "running",
    seasons: [],
  };
  const save = async () => {
    progress.updatedAt = deps.now();
    if (options.progressFile)
      await remote("PROGRESS_WRITE_FAILED", () =>
        deps.saveProgress!(options.progressFile!, structuredClone(progress)),
      );
  };
  await save();
  for (let season = options.from; season <= options.to; season++) {
    const entry: SeasonProgress = { season, outcome: "running" };
    progress.seasons.push(entry);
    await save();
    try {
      if (options.mode === "status") {
        const status = safeStatus(
          await remote("STATUS_READ_FAILED", () => session.status(season)),
        );
        entry.outcome = "read";
        deps.emit({ season, status });
      } else {
        const args: RefreshArgs = {
          deployment: options.deployment,
          season,
          dryRun: options.mode !== "write",
          retention: options.retention,
        };
        const result = observation(
          await remote("REFRESH_FAILED", () => session.refresh(args)),
          args,
        );
        entry.outcome = result.outcome;
        entry.result = result;
        deps.emit({ season, result });
      }
    } catch (error) {
      entry.outcome = "failed";
      entry.error =
        error instanceof OperatorError ? error.message : "SEASON_FAILED";
      deps.emit({ season, outcome: "failed", error: entry.error });
    }
    await save();
    if (entry.outcome === "failed" && !options.continueOnError) break;
  }
  const failed = progress.seasons
    .filter((entry) => entry.outcome === "failed")
    .map((entry) => entry.season);
  const summary = {
    mode: options.mode,
    from: options.from,
    to: options.to,
    attempted: progress.seasons.length,
    succeeded: progress.seasons.length - failed.length,
    failed,
    unattempted: options.to - options.from + 1 - progress.seasons.length,
    complete:
      failed.length === 0 &&
      progress.seasons.length === options.to - options.from + 1,
  };
  progress.state = summary.complete ? "complete" : "failed";
  await save();
  deps.emit({ summary });
  if (failed.length)
    throw new OperatorError(`SEASONS_FAILED: ${failed.join(",")}`);
  return summary;
}
