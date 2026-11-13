"use node";
import { createHash, randomBytes } from "node:crypto";
import { setImmediate as yieldToEventLoop } from "node:timers/promises";
import type {
  FunctionReference,
  FunctionArgs,
  FunctionReturnType,
} from "convex/server";
import type { Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { consumeSeasonAsync, type SeasonInput } from "./model";
import { compactProjection } from "./compact_projection";
import { bytes } from "../native";
import * as c from "../compact";
export const REFRESH_BUDGET_MS = 8 * 60 * 1000;
type RefreshContext = {
  runMutation<R extends FunctionReference<"mutation", "internal">>(
    ref: R,
    args: FunctionArgs<R>,
  ): Promise<FunctionReturnType<R>>;
  runQuery<R extends FunctionReference<"query", "internal">>(
    ref: R,
    args: FunctionArgs<R>,
  ): Promise<FunctionReturnType<R>>;
};
export type RefreshOptions = {
  dryRun?: boolean;
  budget?: c.Budget;
  retention?: c.Retention;
};
/** Fetch boundary is injectable offline. NO mutation occurs until complete plan
 * validation, semantic no-op detection, and both admission gates have passed. */
export async function runRefresh(
  ctx: RefreshContext,
  season: number,
  fetchSeason: (season: number, includePlays: boolean) => Promise<SeasonInput>,
  options: RefreshOptions = {},
): Promise<Infer<typeof c.refreshResult>> {
  const deadline = Date.now() + REFRESH_BUDGET_MS;
  const checkDeadline = () => {
    if (Date.now() >= deadline) throw new Error("REFRESH_TIME_BUDGET_EXCEEDED");
  };
  const playDetailRetained = c.retainPlays(
    season,
    options.retention ?? c.defaultRetention(),
  );
  const input = { ...(await fetchSeason(season, playDetailRetained)) };
  if (input.season !== season) throw new Error("SOURCE_SEASON_MISMATCH");
  // Enforce retention even for injected/operator sources, not just the downloader.
  if (!playDetailRetained) {
    input.plays = [];
    input.sources = input.sources.filter((s) => !s.url.includes("/pbp/"));
  }
  let inputBytes = 0;
  for (const value of Object.values(input))
    for (const item of Array.isArray(value) ? value : [value])
      if ((inputBytes += bytes(item)) > 128 * 1024 ** 2)
        throw new Error("SEASON_INPUT_TOO_LARGE");
  checkDeadline();
  const projection = await consumeSeasonAsync(
    input,
    { statistics: false },
    async () => {
      checkDeadline();
      await yieldToEventLoop();
    },
  );
  let hashes = 0;
  const immutableLeaves = new WeakMap<object, string>();
  const plan = await compactProjection(
    projection,
    playDetailRetained,
    true,
    async (value) => {
      // Do not monopolize the action's event loop with thousands of resolved
      // promises. Let I/O and incremental memory reclamation finish between packs.
      if (hashes++ % 64 === 0) await yieldToEventLoop();
      return createHash("sha256")
        .update(c.canonicalJSON(value, immutableLeaves))
        .digest("hex");
    },
  );
  checkDeadline();
  const status = await ctx.runQuery(internal.nflverse.storage.status, {
    season,
  });
  const old = new Map<string, string>();
  // Same content returns before inventory reads, any control writes, or domain writes.
  const noop = status.fingerprint === plan.fingerprint;
  if (!noop && status.active) {
    let page: number | null = 0;
    do {
      const result: { entries: c.Entry[]; nextPage: number | null } =
        await ctx.runQuery(internal.nflverse.storage.inventory, {
          season,
          active: status.active,
          page,
        });
      for (const e of result.entries) old.set(e.key, e.hash);
      page = result.nextPage;
    } while (page !== null);
  }
  const current = new Map(plan.objects.map((o) => [o.key, o.hash]));
  const changed = noop
    ? []
    : plan.objects.filter((o) => old.get(o.key) !== o.hash);
  const retired = [...old]
    .filter(([key, hash]) => current.get(key) !== hash)
    .map(([key, hash]) => ({ key, hash }));
  const batches = c.publicationBatches(changed, retired);
  const availableMetrics = c.metricAvailability(plan.objects, season);
  const estimate: Infer<typeof c.estimate> = {
    objects: plan.objects.length,
    changedObjects: changed.length,
    reusedObjects: plan.objects.length - changed.length,
    removedObjects: retired.length,
    jsonBytes: plan.jsonBytes,
    nativeIndexBytes: plan.nativeIndexBytes,
    // Reserve control writes/journals + index maintenance conservatively. Not billing.
    writeBytes: noop
      ? 0
      : c.publicationWriteBytes(batches, plan.metadata, availableMetrics),
    seasonPeakBytes: 0,
    globalPeakBytes: 0,
  };
  estimate.seasonPeakBytes = status.storedBytes + estimate.writeBytes;
  estimate.globalPeakBytes = status.globalBytes + estimate.writeBytes;
  const budget = options.budget ?? c.DEFAULT_BUDGET;
  const violations = noop ? [] : c.violations(estimate, budget);
  const result = {
    season,
    fingerprint: plan.fingerprint,
    estimate,
    admitted: !violations.length,
    violations,
    playDetailRetained,
  };
  if (noop) return { ...result, generation: status.active, outcome: "noop" };
  if (options.dryRun)
    return { ...result, generation: null, outcome: "planned" };
  if (violations.length)
    throw new Error(`ADMISSION_BUDGET:${violations.join(",")}`);
  checkDeadline();
  // Batches now own the content. Do not retain a second full-plan reference graph
  // while serializing publication calls, and release each batch after transfer.
  plan.objects.length = 0;
  changed.length = 0;
  const generation: Id<"footballGenerations"> = await ctx.runMutation(
    internal.nflverse.storage.begin,
    {
      season,
      base: status.active,
      root: plan.root,
      fingerprint: plan.fingerprint,
      metadata: plan.metadata,
      availableMetrics,
      estimate,
      budget,
      cursorSecret: randomBytes(32).toString("hex"),
    },
  );
  try {
    for (const [batch, data] of batches.entries()) {
      checkDeadline();
      await ctx.runMutation(internal.nflverse.storage.put, {
        generation,
        batch,
        ...data,
      });
      data.objects = [];
      data.retired = [];
    }
    checkDeadline();
    await ctx.runMutation(internal.nflverse.storage.activate, { generation });
    return { ...result, generation, outcome: "published" };
  } catch (error) {
    await ctx.runMutation(internal.nflverse.storage.fail, {
      generation,
      error: error instanceof Error ? error.message : "Refresh failed",
    });
    throw error;
  }
}
