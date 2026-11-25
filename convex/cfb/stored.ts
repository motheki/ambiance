/** Reading the season-level college documents, which rest packed (see ../pack). */
import type { Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { unpackJson } from "../pack";
import type { RecruitingClass } from "./recruiting_model";
import type { CfbOverviewDoc, leaderCategory } from "./schema";

export type CfbLeaderCategory = Infer<typeof leaderCategory>;
export type RecruitingLists = Pick<RecruitingClass, "teams" | "prospects">;

export const overviewOf = (doc: Doc<"cfbOverviews">) => unpackJson<CfbOverviewDoc>(doc.packed);
export const leaderCategoriesOf = (doc: Doc<"cfbLeaders">) =>
  unpackJson<CfbLeaderCategory[]>(doc.packed);
export const recruitingOf = (doc: Doc<"cfbRecruiting">) => unpackJson<RecruitingLists>(doc.packed);
