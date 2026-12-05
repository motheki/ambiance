import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { buildBracket, type Bracket, type BracketGame } from "@/lib/football/bracket";
import { gameHref } from "@/components/nfl-ui";

export const NFL_ROUNDS = [
  { key: "wildcard", label: "Wild Card", short: "WC" },
  { key: "divisional", label: "Divisional", short: "DIV" },
  { key: "conference", label: "Conference Championships", short: "CONF" },
  { key: "superbowl", label: "Super Bowl", short: "SB" },
] as const;
export type NflRound = (typeof NFL_ROUNDS)[number];

/** Seasons whose postseason is the four rounds above: from the first wild
 * card games, except the sixteen-team tournament of the 1982 strike season. */
const fourRounds = (season: number) => season >= 1978 && season !== 1982;

/**
 * Playoff week → round. The schedule numbers playoff weeks on from the regular
 * season, so the first one is the wild card round. Null when the season's
 * playoffs do not have these rounds; its weeks then keep their numbers.
 */
export function nflPlayoffRounds(games: readonly NflGame[]): Map<number, NflRound> | null {
  const weeks = [
    ...new Set(games.filter((game) => game.seasonType === "POST").map((game) => game.week)),
  ].sort((a, b) => a - b);
  if (!weeks.length) return new Map();
  if (
    !games.every((game) => fourRounds(game.season)) ||
    weeks.at(-1)! - weeks[0] >= NFL_ROUNDS.length
  )
    return null;
  return new Map(weeks.map((week) => [week, NFL_ROUNDS[week - weeks[0]]]));
}

/** Games in each round since the playoffs grew to fourteen teams in 2020. */
const expectedGames = (season: number) => (season >= 2020 ? [6, 4, 2, 1] : [4, 4, 2, 1]);

/**
 * The season's bracket from its playoff games; null when none is published or
 * the rounds are not the modern four. `live` adds the rounds still to be set.
 */
export function nflBracket(
  games: readonly NflGame[],
  teams: readonly NflTeam[],
  live = false,
): Bracket | null {
  const rounds = nflPlayoffRounds(games);
  if (!rounds?.size) return null;
  const byId = new Map(teams.map((team) => [team.id, team]));
  const side = (id: string, score: number | null) => {
    const team = byId.get(id);
    return {
      id,
      name: team?.name ?? id,
      short: team?.abbreviation ?? team?.name ?? id,
      logo: team?.logo ?? null,
      seed: null,
      score,
    };
  };
  const playoff = games.filter((game) => game.seasonType === "POST" && rounds.has(game.week));
  const entries: BracketGame[] = playoff.map((game) => {
    const round = NFL_ROUNDS.indexOf(rounds.get(game.week)!);
    const away = byId.get(game.awayTeam)?.conference ?? null;
    const home = byId.get(game.homeTeam)?.conference ?? null;
    // The Super Bowl is the one game between conferences.
    const conference = round < NFL_ROUNDS.length - 1 && away === home ? away : null;
    return {
      id: game.id,
      round,
      date: game.date,
      completed: game.completed === true,
      href: gameHref(game.id),
      label: conference,
      group: conference,
      sides: [side(game.awayTeam, game.awayScore), side(game.homeTeam, game.homeScore)],
    };
  });
  const final = entries.filter((game) => game.round === NFL_ROUNDS.length - 1);
  if (final.length > 1) return null;
  return buildBracket({
    rounds: NFL_ROUNDS.map(({ key, label }) => ({ key, label })),
    games: entries,
    expected: live && !final.length ? expectedGames(playoff[0].season) : undefined,
  });
}
