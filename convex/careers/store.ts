import { v } from "convex/values";
import { internalMutation, internalQuery, type QueryCtx } from "../_generated/server";
import { playerSeasons } from "../nflverse/profile_read";
import { seasonCatalog } from "../read";
import { footballId } from "../../src/lib/football/ids";
import { CAREER_VERSION, careerLine, careerTarget } from "./model";

/** Upstream pages allowed per window, over every player. */
export const READ_WINDOW_MS = 60_000;
export const READS_PER_WINDOW = 30;

/** The record stored for a player under the current rules, if any. */
export async function storedCareer(ctx: QueryCtx, playerId: string) {
  const doc = await ctx.db
    .query("playerCareers")
    .withIndex("by_player", (q) => q.eq("playerId", playerId))
    .unique();
  return doc?.version === CAREER_VERSION ? doc : null;
}

/** What the reader needs to find a published player's page and prove it is
 * theirs; null when the player is not published here, has no season this
 * record could fill, was already read, or cannot be proven (no headshot). */
export const target = internalQuery({
  args: { id: v.string() },
  returns: v.union(v.object({ name: v.string(), headshot: v.string() }), v.null()),
  handler: async (ctx, { id }) => {
    try {
      footballId(id);
    } catch {
      return null;
    }
    const wanted = careerTarget(await playerSeasons(ctx, await seasonCatalog(ctx), id));
    return wanted && !(await storedCareer(ctx, id)) ? wanted : null;
  },
});

/** Count one upstream request; false when the window is spent. */
export const admit = internalMutation({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const now = Date.now();
    const meter = await ctx.db.query("careerReads").first();
    if (!meter) {
      await ctx.db.insert("careerReads", { windowStart: now, count: 1 });
      return true;
    }
    if (now - meter.windowStart >= READ_WINDOW_MS) {
      await ctx.db.patch("careerReads", meter._id, { windowStart: now, count: 1 });
      return true;
    }
    if (meter.count >= READS_PER_WINDOW) return false;
    await ctx.db.patch("careerReads", meter._id, { count: meter.count + 1 });
    return true;
  },
});

export const save = internalMutation({
  args: {
    playerId: v.string(),
    slug: v.union(v.string(), v.null()),
    lines: v.array(careerLine),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("playerCareers")
      .withIndex("by_player", (q) => q.eq("playerId", args.playerId))
      .unique();
    const doc = { ...args, version: CAREER_VERSION, fetchedAt: Date.now() };
    if (existing) await ctx.db.replace("playerCareers", existing._id, doc);
    else await ctx.db.insert("playerCareers", doc);
    return null;
  },
});
