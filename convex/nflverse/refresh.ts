"use node";
import { v, type Infer } from "convex/values";
import { internalAction } from "../_generated/server";
import { fetchSeason } from "./source";
import { runRefresh } from "./refresh_runner";
import * as c from "../compact";
export const refreshSeason = internalAction({
  args: {
    season: v.number(),
    dryRun: v.optional(v.boolean()),
    budget: v.optional(c.budget),
    retention: v.optional(c.retention),
  },
  returns: c.refreshResult,
  handler: (
    ctx,
    { season, ...options },
  ): Promise<Infer<typeof c.refreshResult>> =>
    runRefresh(
      ctx,
      season,
      (year, includePlays) => fetchSeason(year, fetch, includePlays),
      options,
    ),
});
// Intentionally no daily action/cron path: automatic refresh remains paused until
// operators approve measured plans and the parent-owned deployment budget gate.
