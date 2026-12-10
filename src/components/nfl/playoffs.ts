import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { buildBracket, type Bracket, type BracketGame } from "@/lib/football/bracket";
import { gameHref } from "@/components/nfl-ui";
import { played, standings, winPct } from "@/components/nfl/standings";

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

/** Eight divisions, each champion in the playoffs and at home in the wild card round. */
const FIRST_EIGHT_DIVISION_SEASON = 2002;

/**
 * The teams sitting out the wild card round. Wild card games are played at
 * division champions' grounds, so a division with no team at home that round
 * has its champion resting: its best regular-season record among the teams not
 * playing. Empty unless the whole round is published and every such division
 * has one best record, so a tie the league's tiebreakers settle is not guessed.
 */
export function nflByes(games: readonly NflGame[], teams: readonly NflTeam[]): NflTeam[] {
  const rounds = nflPlayoffRounds(games);
  const season = games[0]?.season ?? 0;
  if (!rounds?.size || season < FIRST_EIGHT_DIVISION_SEASON) return [];
  const [first, second] = expectedGames(season);
  const wild = games.filter(
    (game) => game.seasonType === "POST" && rounds.get(game.week) === NFL_ROUNDS[0],
  );
  if (wild.length !== first) return [];
  const byId = new Map(teams.map((team) => [team.id, team]));
  const playing = new Set(wild.flatMap((game) => [game.awayTeam, game.homeTeam]));
  const hosting = new Set(wild.map((game) => byId.get(game.homeTeam)?.division));
  const table = standings([...teams], [...games]);
  const resting: NflTeam[] = [];
  for (const division of new Set(teams.map((team) => team.division))) {
    if (!division || hosting.has(division)) continue;
    const [best, next] = teams
      .filter((team) => team.division === division && !playing.has(team.id))
      .map((team) => table.get(team.id)!)
      .sort((a, b) => winPct(b.overall) - winPct(a.overall));
    if (!best || !played(best.overall) || !best.team.conference) return [];
    if (next && winPct(next.overall) === winPct(best.overall)) return [];
    resting.push(best.team);
  }
  // Every divisional place not won in the wild card round is a bye.
  return resting.length === second * 2 - first ? resting : [];
}

/**
 * The season's bracket from its playoff games; null when none is published or
 * the rounds are not the modern four. `live` adds the rounds still to be set,
 * with each resting team in a divisional game: who it plays is not known until
 * the wild card round is over, because the league pairs the winners by seed.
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
    byes: live
      ? nflByes(games, teams).map((team) => ({
          round: 1,
          side: side(team.id, null),
          label: team.conference,
          group: team.conference,
        }))
      : undefined,
  });
}
