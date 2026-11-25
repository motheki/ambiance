/** Reading the season-level college documents. They rest packed (see ../pack);
 * a document stored before packing still carries its plain fields until
 * migrate:packDocuments has rewritten it. */
import type { Doc } from "../_generated/dataModel";
import { unpackJson } from "../pack";
import type { RecruitingClass } from "./recruiting_model";
import type { CfbOverviewDoc, leaderCategory } from "./schema";
import type { Infer } from "convex/values";

export type CfbLeaderCategory = Infer<typeof leaderCategory>;
export type RecruitingLists = Pick<RecruitingClass, "teams" | "prospects">;

export function overviewOf(doc: Doc<"cfbOverviews">): CfbOverviewDoc {
  if (doc.packed) return unpackJson<CfbOverviewDoc>(doc.packed);
  const { poll, weeks, fbs, fcs, fbsGames, fbsBoxScoreGames } = doc;
  if (
    poll === undefined ||
    !fbs ||
    !fcs ||
    fbsGames === undefined ||
    fbsBoxScoreGames === undefined
  )
    throw new Error("CFB_OVERVIEW_UNREADABLE");
  return { poll, ...(weeks ? { weeks } : {}), fbs, fcs, fbsGames, fbsBoxScoreGames };
}

export function leaderCategoriesOf(doc: Doc<"cfbLeaders">): CfbLeaderCategory[] {
  if (doc.packed) return unpackJson<CfbLeaderCategory[]>(doc.packed);
  if (!doc.categories) throw new Error("CFB_LEADERS_UNREADABLE");
  return doc.categories;
}

export function recruitingOf(doc: Doc<"cfbRecruiting">): RecruitingLists {
  if (doc.packed) return unpackJson<RecruitingLists>(doc.packed);
  if (!doc.teams || !doc.prospects) throw new Error("CFB_RECRUITING_UNREADABLE");
  return { teams: doc.teams, prospects: doc.prospects };
}
