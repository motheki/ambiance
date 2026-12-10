import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

/** College football DTOs are exactly what the Convex queries return. */
export type CfbOverview = NonNullable<FunctionReturnType<typeof api.cfb.overview>>;
export type CfbLeaders = NonNullable<FunctionReturnType<typeof api.cfb.leaders>>;
export type CfbTeamProfile = NonNullable<FunctionReturnType<typeof api.cfb.team>>;
export type CfbPlayerProfile = NonNullable<FunctionReturnType<typeof api.cfb.player>>;
export type CfbSearch = NonNullable<FunctionReturnType<typeof api.cfb.search>>;
export type CfbWeeks = NonNullable<FunctionReturnType<typeof api.cfb.weeks>>;
export type CfbScoreboard = NonNullable<FunctionReturnType<typeof api.cfb.scoreboard>>;
export type CfbGameProfile = NonNullable<FunctionReturnType<typeof api.cfb.game>>;
export type CfbTeamsDirectory = NonNullable<FunctionReturnType<typeof api.cfb.teams>>;
export type CfbPlayersPage = NonNullable<FunctionReturnType<typeof api.cfb.players>>;
export type CfbSnapshot = NonNullable<FunctionReturnType<typeof api.cfb.snapshot>>;

export type CfbRecord = CfbTeamProfile["team"]["overall"];
export type CfbPoll = NonNullable<CfbOverview["poll"]>;
export type CfbConference = CfbOverview["fbs"][number];
export type CfbScheduleGame = CfbTeamProfile["team"]["schedule"][number];
export type CfbRosterPlayer = CfbTeamProfile["roster"][number];
export type CfbLeaderCategory = CfbLeaders["categories"][number];
export type CfbWeek = CfbWeeks["weeks"][number];
/** One team of the playoff field, as the committee seeded it. */
export type CfbSeed = CfbWeeks["seeds"][number];
export type CfbGame = CfbScoreboard["games"][number];
export type CfbGameSide = CfbGame["home"];
export type CfbBoxSide = NonNullable<CfbGameProfile["box"]>["home"];
export type CfbBoxPlayer = CfbBoxSide["players"][number];
export type CfbTeamBoxLine = NonNullable<CfbBoxSide["totals"]>;
export type CfbBrowsePlayer = CfbPlayersPage["players"][number];

export type CfbRecruiting = NonNullable<FunctionReturnType<typeof api.cfb.recruitingClass>>;
export type CfbRecruitTeam = CfbRecruiting["teams"][number];
export type CfbProspect = CfbRecruiting["prospects"][number];
