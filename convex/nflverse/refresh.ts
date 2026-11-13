"use node";
import { v, type Infer } from "convex/values";
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { fetchSeason, probeSeason } from "./source";
import {
  runRefresh,
  REFRESH_BUDGET_MS,
  type RefreshContext,
  type RefreshOptions,
  type RefreshResult,
} from "./refresh_runner";
import * as c from "../compact";
import {
  assertFence,
  assertTarget,
  sameSource,
  usableCheckpoint,
  validateSourceRevision,
  CHECKPOINT_WRITE_BYTES,
  CHECKPOINT_BATCH_BYTES,
  REFRESH_WRITER_PROTOCOL,
  type CheckpointState,
  type SourceRevision,
} from "./source_revision";

type Environment = Record<string, string | undefined>;
export type DailyDependencies = {
  env: Environment;
  fetcher: typeof fetch;
  probe: typeof probeSeason;
  load: typeof fetchSeason;
};
type TargetOptions = {
  deployment: string;
  season: number;
  dryRun?: boolean;
  retention?: c.Retention;
};
function publisher(
  ctx: RefreshContext,
  deployment: string,
  expected: CheckpointState,
  source: SourceRevision,
  signal: AbortSignal,
  verifySource: () => Promise<void>,
): NonNullable<RefreshOptions["publisher"]> {
  return {
    writeOverhead: CHECKPOINT_WRITE_BYTES,
    batchWriteOverhead: CHECKPOINT_BATCH_BYTES,
    begin: async (publication, batches) => {
      await verifySource();
      signal.throwIfAborted();
      return ctx.runMutation(internal.nflverse.checkpoint.begin, {
        deployment,
        writerProtocol: REFRESH_WRITER_PROTOCOL,
        publication,
        batches,
        expected: { active: expected.active, revision: expected.revision },
        source,
      });
    },
    activate: async (generation) => {
      // Source replacement during upload must not install a successful checkpoint.
      await verifySource();
      signal.throwIfAborted();
      await ctx.runMutation(internal.nflverse.checkpoint.activate, {
        generation,
      });
    },
  };
}

/** Retain the result contract without acquiring/decoding content on a checkpoint
 * hit. Size observations are from the last publication, not fresh billing usage. */
function unchangedResult(
  state: CheckpointState,
  source: SourceRevision,
): RefreshResult {
  const previous = state.estimate;
  return {
    season: source.season,
    generation: state.active,
    outcome: "noop",
    fingerprint: state.fingerprint!,
    estimate: {
      objects: previous?.objects ?? 0,
      changedObjects: 0,
      reusedObjects: previous?.objects ?? 0,
      removedObjects: 0,
      jsonBytes: previous?.jsonBytes ?? 0,
      nativeIndexBytes: previous?.nativeIndexBytes ?? 0,
      writeBytes: 0,
      seasonPeakBytes: previous?.seasonPeakBytes ?? 0,
      globalPeakBytes: previous?.globalPeakBytes ?? 0,
    },
    admitted: true,
    violations: [],
    playDetailRetained: c.retainPlays(source.season, source.retention),
  };
}

/** Shared manual/daily acquisition: one load, pinned reads, reverified publication,
 * atomic checkpoint commit. No billing calls, secrets, or monthly reservations. */
async function refreshTarget(
  ctx: RefreshContext,
  deps: DailyDependencies,
  options: TargetOptions,
): Promise<{
  outcome: "upstream_unchanged" | "checkpointed" | "published" | "planned";
  result: RefreshResult;
}> {
  assertTarget(options.deployment, deps.env.CONVEX_CLOUD_URL);
  const { season } = options;
  if (
    !Number.isInteger(season) ||
    season < 1920 ||
    season > new Date().getUTCFullYear()
  )
    throw new Error("INVALID_SEASON");
  const retention = options.retention ?? c.defaultRetention();
  c.retainPlays(season, retention);
  const deadline = Date.now() + REFRESH_BUDGET_MS;
  const signal = AbortSignal.timeout(REFRESH_BUDGET_MS);
  const expected = await ctx.runQuery(internal.nflverse.checkpoint.read, {
    season,
  });
  if (expected.pending) throw new Error("REFRESH_BUSY");
  const previous = usableCheckpoint(expected);
  const probe = await deps.probe(
    season,
    retention,
    previous,
    deps.fetcher,
    signal,
  );
  validateSourceRevision(probe.revision);
  if (
    probe.revision.season !== season ||
    probe.revision.retention.currentSeason !== retention.currentSeason ||
    probe.revision.retention.completedSeasons !== retention.completedSeasons
  )
    throw new Error("SOURCE_REVISION_MISMATCH");
  if (
    probe.unchanged &&
    expected.active &&
    sameSource(previous, probe.revision)
  ) {
    const current = await ctx.runQuery(internal.nflverse.checkpoint.read, {
      season,
    });
    assertFence(current, expected);
    if (current.pending) throw new Error("REFRESH_BUSY");
    return {
      outcome: "upstream_unchanged",
      result: unchangedResult(expected, probe.revision),
    };
  }
  const verifySource = async () => {
    signal.throwIfAborted();
    const verified = await deps.probe(
      season,
      retention,
      probe.revision,
      deps.fetcher,
      signal,
    );
    if (!verified.unchanged || !sameSource(probe.revision, verified.revision))
      throw new Error("SOURCE_REVISION_CHANGED");
    signal.throwIfAborted();
  };
  const result = await runRefresh(
    ctx,
    season,
    (year, plays) =>
      deps.load(year, deps.fetcher, plays, probe.revision, signal),
    {
      dryRun: options.dryRun,
      retention,
      readStatus: () =>
        ctx.runQuery(internal.nflverse.checkpoint.controlStatus, { season }),
      deadline,
      expectedBase: expected.active,
      publisher: publisher(
        ctx,
        options.deployment,
        expected,
        probe.revision,
        signal,
        verifySource,
      ),
    },
  );
  if (options.dryRun) {
    await verifySource();
    const current = await ctx.runQuery(internal.nflverse.checkpoint.read, {
      season,
    });
    assertFence(current, expected);
    if (current.pending) throw new Error("REFRESH_BUSY");
    return { outcome: "planned", result };
  }
  if (result.outcome === "noop") {
    await verifySource();
    await ctx.runMutation(internal.nflverse.checkpoint.acknowledge, {
      deployment: options.deployment,
      writerProtocol: REFRESH_WRITER_PROTOCOL,
      expected: { active: expected.active, revision: expected.revision },
      source: probe.revision,
      plan: result,
    });
    return { outcome: "checkpointed", result };
  }
  return { outcome: "published", result };
}

export async function runManual(
  ctx: RefreshContext,
  deps: DailyDependencies,
  options: TargetOptions,
): Promise<RefreshResult> {
  return (await refreshTarget(ctx, deps, options)).result;
}

export const refreshSeason = internalAction({
  args: {
    deployment: v.string(),
    season: v.number(),
    dryRun: v.optional(v.boolean()),
    retention: v.optional(c.retention),
  },
  returns: c.refreshResult,
  handler: (ctx, options): Promise<RefreshResult> =>
    runManual(
      ctx,
      {
        env: process.env,
        fetcher: fetch,
        probe: probeSeason,
        load: fetchSeason,
      },
      options,
    ),
});

type DailyPolicy = { deployment: string; retention: c.Retention };
export function dailyPolicy(
  env: Environment,
  now = new Date(),
): DailyPolicy | null {
  const raw = env.NFLVERSE_DAILY_POLICY;
  if (!raw) return null;
  try {
    const config = JSON.parse(raw);
    if (config?.enabled === false) return null;
    if (config?.enabled !== true || typeof config.deployment !== "string")
      throw new Error();
    const retention = {
      ...c.defaultRetention(now),
      ...(config.completedSeasons === undefined
        ? {}
        : { completedSeasons: config.completedSeasons }),
    };
    c.retainPlays(retention.currentSeason, retention);
    assertTarget(config.deployment, env.CONVEX_CLOUD_URL);
    return { deployment: config.deployment, retention };
  } catch {
    throw new Error("INVALID_DAILY_POLICY");
  }
}
const dailyResult = v.union(
  v.object({ outcome: v.literal("disabled") }),
  v.object({
    outcome: v.literal("upstream_unchanged"),
    season: v.number(),
    generation: v.id("footballGenerations"),
  }),
  v.object({
    outcome: v.literal("published"),
    season: v.number(),
    result: c.refreshResult,
  }),
  v.object({
    outcome: v.literal("checkpointed"),
    season: v.number(),
    result: c.refreshResult,
    controlWriteBytes: v.number(),
  }),
);
type DailyResult = Infer<typeof dailyResult>;
export async function runDaily(
  ctx: RefreshContext,
  deps: DailyDependencies,
): Promise<DailyResult> {
  const config = dailyPolicy(deps.env);
  if (!config) return { outcome: "disabled" };
  const season = config.retention.currentSeason;
  const { outcome, result } = await refreshTarget(ctx, deps, {
    ...config,
    season,
  });
  if (outcome === "upstream_unchanged")
    return { outcome, season, generation: result.generation! };
  if (outcome === "checkpointed")
    return {
      outcome,
      season,
      result,
      controlWriteBytes: CHECKPOINT_WRITE_BYTES,
    };
  return { outcome: "published", season, result };
}
export const daily = internalAction({
  args: {},
  returns: dailyResult,
  handler: (ctx): Promise<DailyResult> =>
    runDaily(ctx, {
      env: process.env,
      fetcher: fetch,
      probe: probeSeason,
      load: fetchSeason,
    }),
});
