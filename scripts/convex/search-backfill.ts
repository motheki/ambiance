/** Derived-view backfill: the typeahead index, NFL leaderboards and peers, and
 * NFL profile rows. Importing this module performs no auth or remote
 * I/O. Same conventions as scripts/convex/refresh.ts and cfb-refresh.ts:
 * explicit deployment, dry run by default, confirmed writes, a second
 * confirmation for production. Publication keeps the index current on its
 * own; this rebuilds it from seasons that are already published. */
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { FunctionReturnType } from "convex/server";
import { adminClient } from "./client";
import { OperatorError } from "./usage";
import { internal } from "../../convex/_generated/api";

export const HELP = `Usage: data:search --deployment <exact-name> [--view search|stats|profiles] [--league nfl|college|all] [--from <year>] [--to <year>] [mode]
Views: search (default) is the cross-league typeahead index; stats is the NFL
  precomputed leaderboards and percentile peers; profiles is the per-season rows
  NFL player and team pages read (both NFL only, --status unsupported).
Modes (exclusive): --dry-run (default), --status, --write
  --dry-run: read each published season and report entities and transactions; no writes.
  --status: report each season's indexed membership; no season reads.
  --write --confirm-deployment <name>: sync every published season of the league(s).
  Production writes also require --confirm-production-write <name>.
--league defaults to all. --from/--to optionally narrow the published seasons.
  --continue-on-error  record failed seasons and continue; exit nonzero if ANY fail
Seasons run one at a time, newest first, each in bounded shard transactions. An
unchanged season writes nothing, so rerunning a range is safe.
--help prints this text without authentication or remote access.`;

type League = "nfl" | "college";
export type SyncResult = FunctionReturnType<typeof internal.search.sync.syncSeason>;
export type BuildResult = FunctionReturnType<typeof internal.nflverse.derived.buildSeason>;
export type ProfileResult = FunctionReturnType<typeof internal.nflverse.profiles.buildSeason>;
export type SearchOperatorOptions = {
  deployment: string;
  view: "search" | "stats" | "profiles";
  leagues: League[];
  from?: number;
  to?: number;
  mode: "dry-run" | "status" | "write";
  confirmDeployment?: string;
  confirmProductionWrite?: string;
  continueOnError: boolean;
};
export type SearchOperatorSession = {
  deployment: string;
  url: string;
  type: string;
  seasons(league: League): Promise<number[]>;
  sync(args: { league: League; season: number; dryRun: boolean }): Promise<SyncResult>;
  build(args: { season: number; dryRun: boolean }): Promise<BuildResult>;
  profiles(args: { season: number; dryRun: boolean }): Promise<ProfileResult>;
  status(args: { league: League; season: number }): Promise<unknown>;
};
export type SearchOperatorDependencies = {
  connect(deployment: string): Promise<SearchOperatorSession>;
  now(): number;
  emit(value: unknown): void;
};

function year(raw: string | undefined) {
  if (raw === undefined) return undefined;
  if (!/^[1-9]\d{3}$/.test(raw)) throw new OperatorError("INVALID_NUMERIC_OPTION");
  return Number(raw);
}
function validateOptions(options: SearchOperatorOptions) {
  if (
    !/^[a-z]+-[a-z]+-\d+$/.test(options.deployment) ||
    !["dry-run", "status", "write"].includes(options.mode) ||
    !options.leagues.length ||
    !["search", "stats", "profiles"].includes(options.view) ||
    (options.view !== "search" &&
      (options.mode === "status" || options.leagues.some((l) => l !== "nfl"))) ||
    (options.from !== undefined && options.to !== undefined && options.from > options.to)
  )
    throw new OperatorError("INVALID_OPERATOR_TARGET_OR_RANGE");
  if (options.mode === "write" && options.confirmDeployment !== options.deployment)
    throw new OperatorError("WRITE_REQUIRES_MATCHING_CONFIRM_DEPLOYMENT");
}
export function parseSearchArgs(args: string[]): SearchOperatorOptions | null {
  let values;
  try {
    ({ values } = parseArgs({
      args,
      allowPositionals: false,
      strict: true,
      options: {
        deployment: { type: "string" },
        view: { type: "string" },
        league: { type: "string" },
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
  const view = values.view ?? "search";
  if (view !== "search" && view !== "stats" && view !== "profiles")
    throw new OperatorError("INVALID_VIEW");
  const league = values.league ?? (view === "search" ? "all" : "nfl");
  if (!["all", "nfl", "college"].includes(league)) throw new OperatorError("INVALID_LEAGUE");
  const options: SearchOperatorOptions = {
    deployment: values.deployment ?? "",
    view,
    leagues: league === "all" ? ["nfl", "college"] : [league as League],
    from: year(values.from),
    to: year(values.to),
    mode: modes[0] ?? "dry-run",
    confirmDeployment: values["confirm-deployment"],
    confirmProductionWrite: values["confirm-production-write"],
    continueOnError: values["continue-on-error"] ?? false,
  };
  validateOptions(options);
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
const NUMBERS = ["entities", "players", "teams", "transactions", "ms"] as const;
const COUNTS = ["inserted", "updated", "unchanged", "retired", "deleted"] as const;
/** Echo only validated public fields of a sync result. */
function observation(raw: SyncResult, league: League, season: number, dryRun: boolean) {
  const result = raw as unknown as Record<string, unknown> | null;
  const counts = (result?.counts ?? null) as Record<string, unknown> | null;
  if (
    !result ||
    result.league !== league ||
    result.season !== season ||
    !(dryRun ? ["planned", "missing"] : ["synced", "missing"]).includes(result.outcome as string) ||
    (result.generation !== null && typeof result.generation !== "string") ||
    NUMBERS.some((key) => !Number.isSafeInteger(result[key]) || (result[key] as number) < 0) ||
    !counts ||
    COUNTS.some((key) => !Number.isSafeInteger(counts[key]) || (counts[key] as number) < 0)
  )
    throw new OperatorError(
      result?.outcome === "stale" ? "SEASON_REPUBLISHED_DURING_SYNC" : "INVALID_SYNC_RESULT",
    );
  return {
    league,
    season,
    outcome: raw.outcome,
    generation: raw.generation,
    ...Object.fromEntries(NUMBERS.map((key) => [key, raw[key]])),
    counts: Object.fromEntries(COUNTS.map((key) => [key, raw.counts[key]])),
  };
}
/** Echo only validated public fields of a stats build result. */
function built(raw: BuildResult, season: number, dryRun: boolean) {
  const result = raw as unknown as Record<string, unknown> | null;
  if (
    !result ||
    result.season !== season ||
    !(dryRun ? ["planned", "missing"] : ["built", "missing"]).includes(result.outcome as string) ||
    (result.generation !== null && typeof result.generation !== "string") ||
    ["leaders", "peers", "ms"].some(
      (key) => !Number.isSafeInteger(result[key]) || (result[key] as number) < 0,
    )
  )
    throw new OperatorError(
      result?.outcome === "stale" ? "SEASON_REPUBLISHED_DURING_SYNC" : "INVALID_BUILD_RESULT",
    );
  return {
    season,
    outcome: raw.outcome,
    generation: raw.generation,
    leaders: raw.leaders,
    peers: raw.peers,
    ms: raw.ms,
  };
}
const PROFILE_NUMBERS = ["rows", "written", "removed", "ms"] as const;
/** Echo only validated public fields of a profile build result. A season
 * already built for its snapshot is `current`; one whose snapshot predates the
 * format the build reads is `unsupported` and stays answered from the snapshot. */
function profiled(raw: ProfileResult, season: number, dryRun: boolean) {
  const result = raw as unknown as Record<string, unknown> | null;
  if (
    !result ||
    result.season !== season ||
    ![dryRun ? "planned" : "built", "current", "missing", "unsupported"].includes(
      result.outcome as string,
    ) ||
    (result.generation !== null && typeof result.generation !== "string") ||
    PROFILE_NUMBERS.some((key) => !Number.isSafeInteger(result[key]) || (result[key] as number) < 0)
  )
    throw new OperatorError(
      result?.outcome === "stale" ? "SEASON_REPUBLISHED_DURING_SYNC" : "INVALID_BUILD_RESULT",
    );
  return {
    season,
    outcome: raw.outcome,
    generation: raw.generation,
    ...Object.fromEntries(PROFILE_NUMBERS.map((key) => [key, raw[key]])),
  };
}
function safeStatus(raw: unknown) {
  const status = raw as Record<string, unknown> | null;
  if (
    !status ||
    !Number.isSafeInteger(status.members) ||
    !Number.isSafeInteger(status.shards) ||
    (status.generation !== null && typeof status.generation !== "string")
  )
    throw new OperatorError("INVALID_STATUS_RESULT");
  return {
    generation: status.generation,
    shards: status.shards,
    members: status.members,
  };
}

/** One awaited sync per published season, league by league, newest first. */
export async function runSearchOperator(
  options: SearchOperatorOptions,
  deps: SearchOperatorDependencies,
) {
  validateOptions(options);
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
  const targets: { league: League; season: number }[] = [];
  for (const league of options.leagues) {
    const seasons = await remote("SEASON_CATALOG_FAILED", () => session.seasons(league));
    if (!Array.isArray(seasons) || seasons.some((s) => !Number.isSafeInteger(s)))
      throw new OperatorError("INVALID_SEASON_CATALOG");
    for (const season of seasons)
      if (
        (options.from === undefined || season >= options.from) &&
        (options.to === undefined || season <= options.to)
      )
        targets.push({ league, season });
  }
  deps.emit({
    target: `${session.type}:${session.deployment}`,
    view: options.view,
    mode: options.mode,
    leagues: options.leagues,
    seasons: targets.length,
  });
  const failed: string[] = [];
  let attempted = 0;
  const started = deps.now();
  for (const { league, season } of targets) {
    attempted++;
    try {
      if (options.mode === "status") {
        const status = safeStatus(
          await remote("STATUS_READ_FAILED", () => session.status({ league, season })),
        );
        deps.emit({ league, season, status });
      } else if (options.view === "profiles") {
        const dryRun = options.mode !== "write";
        const result = profiled(
          await remote("BUILD_FAILED", () => session.profiles({ season, dryRun })),
          season,
          dryRun,
        );
        deps.emit({ league, season, result });
      } else if (options.view === "stats") {
        const dryRun = options.mode !== "write";
        const result = built(
          await remote("BUILD_FAILED", () => session.build({ season, dryRun })),
          season,
          dryRun,
        );
        deps.emit({ league, season, result });
      } else {
        const dryRun = options.mode !== "write";
        const result = observation(
          await remote("SYNC_FAILED", () => session.sync({ league, season, dryRun })),
          league,
          season,
          dryRun,
        );
        deps.emit({ league, season, result });
      }
    } catch (error) {
      failed.push(`${league}:${season}`);
      deps.emit({
        league,
        season,
        outcome: "failed",
        error: error instanceof OperatorError ? error.message : "SEASON_FAILED",
      });
      if (!options.continueOnError) break;
    }
  }
  const summary = {
    mode: options.mode,
    attempted,
    succeeded: attempted - failed.length,
    failed,
    unattempted: targets.length - attempted,
    complete: failed.length === 0 && attempted === targets.length,
    ms: deps.now() - started,
  };
  deps.emit({ summary });
  if (failed.length) throw new OperatorError(`SEASONS_FAILED: ${failed.join(",")}`);
  return summary;
}

/** Pure adapter from the admin client to the functions the operator uses. */
export function createSearchSession({
  client,
  deployment,
  url,
  type,
}: Awaited<ReturnType<typeof adminClient>>): SearchOperatorSession {
  return {
    deployment,
    url,
    type,
    seasons: (league) => client.query(internal.search.sync.seasons, { league }),
    sync: (args) => client.action(internal.search.sync.syncSeason, args),
    build: (args) => client.action(internal.nflverse.derived.buildSeason, args),
    profiles: (args) => client.action(internal.nflverse.profiles.buildSeason, args),
    status: (args) => client.query(internal.search.sync.status, args),
  };
}

export async function main(
  args = process.argv.slice(2),
  deps: SearchOperatorDependencies = {
    now: Date.now,
    emit: (value) => console.log(typeof value === "string" ? value : JSON.stringify(value)),
    connect: async (deployment) => createSearchSession(await adminClient(deployment)),
  },
) {
  const options = parseSearchArgs(args);
  if (!options) {
    deps.emit(HELP);
    return;
  }
  return runSearchOperator(options, deps);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(
      error instanceof OperatorError
        ? error.message
        : "OPERATOR_FAILED: no automatic retry; inspect the target and rerun",
    );
    process.exitCode = 1;
  });
}
