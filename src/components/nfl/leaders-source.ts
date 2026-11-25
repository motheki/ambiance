import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { answerNflQuestion } from "@/lib/nfl-question-server";
import { footballCachePolicy, footballCacheTags } from "@/lib/football/cache-policy";
import type { StatKind } from "@/lib/format";

/**
 * The leaders page reads through this one adapter. Today it asks the question
 * service for each board ("Sacks leaders in 2026"), which ranks every player
 * in the season; a dedicated leaders query can replace `readBoard` without
 * touching the page.
 */
export type NflLeaderRow = {
  rank: number;
  playerId: string;
  name: string;
  /** Team abbreviation as published. */
  team: string | null;
  position: string;
  value: number;
};
export type NflLeaderBoard = {
  key: string;
  label: string;
  kind: StatKind;
  rows: NflLeaderRow[];
};
type BoardDefinition = { key: string; label: string; kind: StatKind };
export type NflLeaderGroup = { id: string; label: string; boards: BoardDefinition[] };

const board = (key: string, label: string, kind: StatKind = "count"): BoardDefinition => ({
  key,
  label,
  kind,
});

export const LEADER_GROUPS: NflLeaderGroup[] = [
  {
    id: "passing",
    label: "Passing",
    boards: [
      board("passingYards", "Passing yards"),
      board("passingTds", "Passing touchdowns"),
      board("completionPercentage", "Completion percentage", "percent"),
      board("yardsPerPassAttempt", "Yards per pass attempt", "average"),
    ],
  },
  {
    id: "rushing",
    label: "Rushing",
    boards: [
      board("rushingYards", "Rushing yards"),
      board("rushingTds", "Rushing touchdowns"),
      board("yardsPerCarry", "Yards per carry", "average"),
      board("rushingAttempts", "Rushing attempts"),
    ],
  },
  {
    id: "receiving",
    label: "Receiving",
    boards: [
      board("receivingYards", "Receiving yards"),
      board("receptions", "Receptions"),
      board("receivingTds", "Receiving touchdowns"),
      board("yardsPerReception", "Yards per reception", "average"),
    ],
  },
  {
    id: "defense",
    label: "Defense",
    boards: [
      board("sacks", "Sacks"),
      board("soloTackles", "Solo tackles"),
      board("tacklesForLoss", "Tackles for loss"),
      board("defensiveInterceptions", "Defensive interceptions"),
      board("passesDefended", "Passes defended"),
      board("QBHits", "Quarterback hits"),
    ],
  },
  {
    id: "special",
    label: "Special teams",
    boards: [
      board("fieldGoalsMade", "Field goals made"),
      board("fieldGoalPercentage", "Field goal percentage", "percent"),
      board("puntYards", "Punt yards"),
      board("kickReturnYards", "Kick return yards"),
    ],
  },
];

async function cachedBoard(definition: BoardDefinition, season: number): Promise<NflLeaderBoard> {
  "use cache";
  // The question parser reads the clock; inside this scope that is part of the cached result.
  cacheLife(footballCachePolicy(season));
  cacheTag(...footballCacheTags(season));
  const answer = await answerNflQuestion(`${definition.label} leaders in ${season}`, season);
  const rows =
    answer.kind !== "players" && answer.season === season && answer.metric.key === definition.key
      ? answer.rows
      : [];
  return {
    ...definition,
    rows: rows.map((row) => ({
      rank: row.rank,
      playerId: row.playerId,
      name: row.name,
      team: row.team,
      position: row.position,
      value: row.value,
    })),
  };
}

/** A failed board is empty for this request only; failures are never cached. */
async function readBoard(definition: BoardDefinition, season: number): Promise<NflLeaderBoard> {
  try {
    return await cachedBoard(definition, season);
  } catch {
    return { ...definition, rows: [] };
  }
}

/** Boards for the given groups (all by default), each ranked highest first. */
export async function getNflLeaderBoards(
  season: number,
  groups: string[] = LEADER_GROUPS.map((group) => group.id),
): Promise<{ id: string; label: string; boards: NflLeaderBoard[] }[]> {
  return Promise.all(
    LEADER_GROUPS.filter((group) => groups.includes(group.id)).map(async (group) => ({
      id: group.id,
      label: group.label,
      boards: await Promise.all(group.boards.map((definition) => readBoard(definition, season))),
    })),
  );
}

/** A few headline boards, for overview pages. */
export async function getNflHeadlineBoards(season: number): Promise<NflLeaderBoard[]> {
  return Promise.all(
    [
      board("passingYards", "Passing yards"),
      board("rushingYards", "Rushing yards"),
      board("receivingYards", "Receiving yards"),
      board("sacks", "Sacks"),
    ].map((definition) => readBoard(definition, season)),
  );
}
