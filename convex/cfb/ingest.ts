"use node";
/** College football ingestion: acquire through sportsdataverse, model with pure
 * functions, then publish a new generation (see ./publish and ./store). */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, type ActionCtx } from "../_generated/server";
import { currentCfbSeason, isCfbSeason } from "../../src/lib/cfb/season";
import { withSdv } from "../sdv/client";
import { acquireSeason } from "./acquire";
import { modelSeason } from "./model";
import { publishModel, refreshResult } from "./publish";

async function refresh(ctx: Pick<ActionCtx, "runMutation">, season: number, dryRun: boolean) {
  const now = new Date();
  if (!isCfbSeason(season, now)) throw new Error("CFB_INVALID_SEASON");
  // One library transport for every league: host allow-list, size cap, no credentials.
  const input = await withSdv(fetch, undefined, () => acquireSeason(season, now));
  return publishModel(ctx, modelSeason(input), dryRun);
}

/** Refresh one season. `dryRun` downloads and models but writes nothing. */
export const refreshSeason = internalAction({
  args: { season: v.number(), dryRun: v.optional(v.boolean()) },
  returns: refreshResult,
  handler: (ctx, { season, dryRun }) => refresh(ctx, season, dryRun ?? false),
});

/** Daily: keep the season in progress current. Inert until an operator has
 * imported at least one season, and a no-op when upstream is unchanged. */
export const daily = internalAction({
  args: {},
  returns: v.union(refreshResult, v.null()),
  handler: async (ctx) => {
    if (!(await ctx.runQuery(internal.cfb.store.tracked, {}))) return null;
    return refresh(ctx, currentCfbSeason(), false);
  },
});
