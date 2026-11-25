import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { recruitingClassFields } from "./recruiting_model";

/** Teams of the latest published season, for matching On3 schools. */
export const teamRefs = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      teamId: v.string(),
      name: v.string(),
      abbreviation: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx) => {
    const seasons = await ctx.db.query("cfbSeasons").withIndex("by_season").order("desc").take(8);
    const latest = seasons.find((row) => row.active);
    if (!latest?.active) return [];
    const overview = await ctx.db
      .query("cfbOverviews")
      .withIndex("by_generation", (q) => q.eq("generation", latest.active!))
      .unique();
    if (!overview) return [];
    return [...overview.fbs, ...overview.fcs].flatMap((conference) =>
      conference.teams.map(({ teamId, name, abbreviation }) => ({ teamId, name, abbreviation })),
    );
  },
});

/** Replace one class year's snapshot. */
export const save = internalMutation({
  args: recruitingClassFields,
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("cfbRecruiting")
      .withIndex("by_year", (q) => q.eq("year", args.year))
      .unique();
    if (existing) await ctx.db.replace("cfbRecruiting", existing._id, args);
    else await ctx.db.insert("cfbRecruiting", args);
    return null;
  },
});
