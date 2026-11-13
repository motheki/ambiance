"use node";
import { v, type Infer } from "convex/values";
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { fetchSeason } from "./source";
import { runRefresh } from "./refresh-runner";
import { counts } from "../native";

const result = v.object({
  season: v.number(),
  generation: v.id("footballGenerations"),
  counts,
});
export const refreshSeason = internalAction({
  args: { season: v.number() },
  returns: result,
  handler: (ctx, { season }): Promise<Infer<typeof result>> => runRefresh(ctx, season, fetchSeason),
});
export const daily = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = new Date();
    const season = now.getUTCFullYear() - (now.getUTCMonth() < 2 ? 1 : 0);
    await ctx.runAction(internal.nflverse.refresh.refreshSeason, { season });
    return null;
  },
});
