import type { FunctionReturnType } from "convex/server";
import type { api } from "../../convex/_generated/api";

/** College football DTOs are exactly what the Convex queries return. */
export type CfbOverview = NonNullable<FunctionReturnType<typeof api.cfb.overview>>;
export type CfbLeaders = NonNullable<FunctionReturnType<typeof api.cfb.leaders>>;
export type CfbTeamProfile = NonNullable<FunctionReturnType<typeof api.cfb.team>>;
export type CfbPlayerProfile = NonNullable<FunctionReturnType<typeof api.cfb.player>>;
export type CfbSearch = NonNullable<FunctionReturnType<typeof api.cfb.search>>;

export type CfbRecord = CfbTeamProfile["team"]["overall"];
export type CfbPoll = NonNullable<CfbOverview["poll"]>;
export type CfbConference = CfbOverview["fbs"][number];
export type CfbScheduleGame = CfbTeamProfile["team"]["schedule"][number];
export type CfbRosterPlayer = CfbTeamProfile["roster"][number];
export type CfbLeaderCategory = CfbLeaders["categories"][number];
