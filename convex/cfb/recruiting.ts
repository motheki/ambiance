"use node";
/** College recruiting acquisition: On3 class rankings and prospect rankings
 * through sportsdataverse, one class year per snapshot. */
import { v, type Infer } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction, type ActionCtx } from "../_generated/server";
import { sdv, withSdv } from "../sdv/client";
import {
  PROSPECT_PAGES,
  currentClassYear,
  isClassYear,
  modelProspects,
  modelTeams,
  orgIndex,
  slugMatcher,
  teamMatcher,
  type TeamRef,
} from "./recruiting_model";

type On3 = Record<string, (params: Record<string, unknown>) => Promise<unknown>>;
const on3 = () => (sdv as unknown as { on3: On3 }).on3;
/** On3's sport key and slug for football. */
const FOOTBALL = { key: 1, slug: "football" };

const summary = v.object({
  year: v.number(),
  teams: v.number(),
  matchedTeams: v.number(),
  prospects: v.number(),
});

async function refreshYear(
  ctx: Pick<ActionCtx, "runQuery" | "runMutation">,
  year: number,
): Promise<Infer<typeof summary>> {
  if (!isClassYear(year)) throw new Error("RECRUITING_INVALID_YEAR");
  const refs: TeamRef[] = await ctx.runQuery(internal.cfb.recruiting_store.teamRefs, {});
  const match = teamMatcher(refs);
  const { teams, prospects } = await withSdv(fetch, AbortSignal.timeout(120_000), async () => {
    const teamPage = await on3().on3TeamRankingTeamRankings({
      sport_slug: FOOTBALL.slug,
      year,
    });
    const prospectPages = [];
    for (let page = 1; page <= PROSPECT_PAGES; page++)
      prospectPages.push(
        await on3().on3PersonSportRankings({
          sport_key: FOOTBALL.key,
          year,
          page,
        }),
      );
    return {
      teams: modelTeams(teamPage, match),
      prospects: modelProspects(prospectPages, match, orgIndex(teamPage, match), slugMatcher(refs)),
    };
  });
  // An empty answer is an upstream fault, never a class with no recruits.
  if (!teams.length || !prospects.length) throw new Error("RECRUITING_EMPTY");
  await ctx.runMutation(internal.cfb.recruiting_store.save, {
    year,
    retrievedAt: Date.now(),
    teams,
    prospects,
  });
  return {
    year,
    teams: teams.length,
    matchedTeams: teams.filter((team) => team.teamId).length,
    prospects: prospects.length,
  };
}

/** Operator import of chosen class years. */
export const refresh = internalAction({
  args: { years: v.array(v.number()) },
  returns: v.array(summary),
  handler: async (ctx, { years }) => {
    const done = [];
    for (const year of years.slice(0, 8)) done.push(await refreshYear(ctx, year));
    return done;
  },
});

/** Daily: the class being recruited and the one that just signed. */
export const daily = internalAction({
  args: {},
  returns: v.array(summary),
  handler: async (ctx) => {
    const current = currentClassYear();
    const done = [];
    for (const year of [current, current - 1]) done.push(await refreshYear(ctx, year));
    return done;
  },
});
