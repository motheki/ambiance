import "server-only";
import { searchPlayers } from "@/lib/nfl-server";
import type { NflGame, NflPlayer, NflTeam } from "@/lib/nfl-types";
import { RankedList } from "@/components/data/ranked-list";
import { defaultGameWeeks, splitGames } from "@/components/nfl-order";
import { gameWeekLabel, playerHref } from "@/components/nfl-ui";
export { ScoreTiles } from "@/components/nfl/score-tiles";
import { formatCount } from "@/lib/format";

const LEADERS = [
  { key: "passingYards", label: "Passing yards", short: "Pass yds", position: "QB" },
  { key: "rushingYards", label: "Rushing yards", short: "Rush yds", position: "RB" },
  { key: "receivingYards", label: "Receiving yards", short: "Rec yds", position: "WR" },
] as const;
export type NflLeaderCategory = {
  key: (typeof LEADERS)[number]["key"];
  label: string;
  short: string;
  rows: NflPlayer[];
};

/**
 * Yardage leaders from the season's browse order, which ranks each position
 * by production. A few extra rows are read so the list can be re-sorted by
 * the statistic itself.
 */
export async function getNflLeaders(season: number | undefined, size = 5) {
  return Promise.all(
    LEADERS.map(async ({ key, label, short, position }): Promise<NflLeaderCategory> => {
      const result = await searchPlayers({
        query: "",
        season,
        position,
        limit: size + 5,
        offset: 0,
      });
      const rows = result.players
        .filter((player) => typeof player[key] === "number")
        .sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0))
        .slice(0, size);
      return { key, label, short, rows };
    }),
  );
}

export function NflLeaderList({
  category,
  teams,
  season,
}: {
  category: NflLeaderCategory;
  teams: NflTeam[];
  season: number;
}) {
  const abbreviation = new Map(teams.map((team) => [team.id, team.abbreviation ?? team.name]));
  return (
    <RankedList
      label={`${category.label} leaders`}
      rows={category.rows.map((player) => ({
        key: player.id,
        name: player.name,
        href: playerHref(player.id, season),
        image: player.headshot,
        imageKind: "headshot",
        detail: player.team ? (abbreviation.get(player.team) ?? null) : null,
        value: formatCount(player[category.key]),
      }))}
    />
  );
}

/** The most recent week with results, as compact score tiles. */
export function latestResults(games: NflGame[], asOfDate: string) {
  const { scores } = defaultGameWeeks(games, asOfDate);
  const week = games
    .filter(
      (game) =>
        game.completed && game.seasonType === scores.type && String(game.week) === scores.week,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return {
    label: scores.week ? gameWeekLabel(scores.type, Number(scores.week)) : null,
    games: week,
  };
}

export function nextGames(games: NflGame[], asOfDate: string) {
  const { schedule } = defaultGameWeeks(games, asOfDate);
  const week = splitGames(games, asOfDate).upcoming.filter(
    (game) => game.seasonType === schedule.type && String(game.week) === schedule.week,
  );
  return {
    label: schedule.week ? gameWeekLabel(schedule.type, Number(schedule.week)) : null,
    games: week,
  };
}
