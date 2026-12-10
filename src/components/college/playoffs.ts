import type { CfbGame, CfbSeed } from "@/lib/cfb-types";
import {
  buildBracket,
  type Bracket,
  type BracketGame,
  type BracketRound,
  type BracketSide,
} from "@/lib/football/bracket";
import { cfbGameHref, cfbLogo } from "@/components/cfb-ui";

export type CfbDivision = "fbs" | "fcs";

const ROUNDS = {
  first: { key: "first", label: "First round" },
  second: { key: "second", label: "Second round" },
  quarterfinal: { key: "quarterfinal", label: "Quarterfinals" },
  semifinal: { key: "semifinal", label: "Semifinals" },
  final: { key: "final", label: "Championship" },
} as const;
type RoundKey = keyof typeof ROUNDS;

/** The College Football Playoff (FBS) and the FCS Championship, first round to title game. */
export function cfbRounds(division: CfbDivision): BracketRound[] {
  return division === "fbs"
    ? [ROUNDS.first, ROUNDS.quarterfinal, ROUNDS.semifinal, ROUNDS.final]
    : [ROUNDS.first, ROUNDS.second, ROUNDS.quarterfinal, ROUNDS.semifinal, ROUNDS.final];
}

/** The playoff began with the 2014 season; before it one title game followed the bowls. */
export const FIRST_CFP_SEASON = 2014;
const CFP = /\b(?:college football playoff|cfp)\b/i;
/** A playoff game is known by its published label; other bowls have none of these. */
export function cfpRound(notes: string | null): RoundKey | null {
  if (!notes) return null;
  if (/\bsemifinal/i.test(notes)) return "semifinal";
  if (!CFP.test(notes)) return null;
  if (/\bfirst round\b/i.test(notes)) return "first";
  if (/\bquarterfinal/i.test(notes)) return "quarterfinal";
  return /\bnational championship\b/i.test(notes) ? "final" : null;
}

const FCS = /^(?:fcs championship|ncaa division i football championship)\b/i;
/** "FCS Championship - Second Round"; the title game has no round after the name. */
export function fcsRound(notes: string | null): RoundKey | null {
  if (!notes || !FCS.test(notes)) return null;
  if (/\bfirst round\b/i.test(notes)) return "first";
  if (/\bsecond round\b/i.test(notes)) return "second";
  if (/\bquarterfinal/i.test(notes)) return "quarterfinal";
  if (/\bsemifinal/i.test(notes)) return "semifinal";
  return /championship\s*$/i.test(notes) ? "final" : null;
}

/**
 * The bowl a playoff game was played as, from its label: "Rose Bowl" from
 * "… Quarterfinal at the Rose Bowl Presented by …". Kept as published
 * otherwise; null when the label names no bowl.
 */
export function bowlName(notes: string | null): string | null {
  if (!notes) return null;
  const at = /\bat the (.+)$/i.exec(notes);
  const name = (at ? at[1] : notes)
    .replace(/\s+(?:presented|pres\.?)\s+by\b.*$/i, "")
    .replace(/\s+-\s+.*$/, "")
    .replace(/\s+game$/i, "")
    .trim();
  return /\bbowl\b/i.test(name) ? name : null;
}

/** Games in each round of today's formats, for a bracket still being played. */
const expectedGames = (division: CfbDivision, season: number) =>
  division === "fcs" ? [8, 8, 4, 2, 1] : season >= 2024 ? [4, 4, 2, 1] : [0, 0, 2, 1];

/**
 * A subdivision's bracket from the season's late games. Null when no playoff
 * game is published, or when the published games do not reach one title game
 * and the bracket is not `live` (still being played): half a past bracket
 * would read as the whole of it.
 *
 * `seeds` is the playoff committee's seeding of the FBS field. While that
 * bracket is live it is drawn whole from them: a seed with a bye waits in the
 * quarterfinal its first-round game leads to.
 */
export function cfbBracket(
  games: readonly CfbGame[],
  division: CfbDivision,
  season: number,
  live = false,
  seeds: readonly CfbSeed[] = [],
): Bracket | null {
  if (division === "fbs" && season < FIRST_CFP_SEASON) return null;
  const seedOf = new Map(
    division === "fbs" ? seeds.map((entry) => [entry.teamId, entry.seed]) : [],
  );
  const rounds = cfbRounds(division);
  const index = (key: RoundKey) => rounds.findIndex((round) => round.key === key);
  const pool = [...new Map(games.map((game) => [game.gameId, game])).values()].filter(
    (game) =>
      game.home.subdivision === division &&
      game.away.subdivision === division &&
      (division === "fcs" || game.seasonType === "postseason"),
  );
  const round = new Map<string, number>();
  for (const game of pool) {
    const key = division === "fbs" ? cfpRound(game.notes) : fcsRound(game.notes);
    if (key && index(key) >= 0) round.set(game.gameId, index(key));
  }
  const last = rounds.length - 1;
  const finals = pool.filter((game) => round.get(game.gameId) === last);
  if (finals.length > 1 || (!finals.length && !live)) return null;
  // Two seasons label only the title game. Each finalist's bowl before it was
  // its semifinal: the playoff had four teams until 2024.
  if (
    division === "fbs" &&
    finals.length === 1 &&
    ![...round.values()].some((value) => value === last - 1)
  )
    for (const side of [finals[0].home, finals[0].away]) {
      const semifinal = pool
        .filter(
          (game) =>
            !round.has(game.gameId) &&
            (game.date ?? "") < (finals[0].date ?? "") &&
            (game.home.teamId === side.teamId || game.away.teamId === side.teamId),
        )
        .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""))[0];
      if (semifinal) round.set(semifinal.gameId, last - 1);
    }
  const side = (team: CfbGame["home"]) => ({
    id: team.teamId,
    name: team.name,
    short: team.abbreviation || team.name,
    logo: team.logo ?? cfbLogo(team.teamId),
    // The committee's seed when it is published; a ranking is the nearest thing before.
    seed: division === "fbs" ? (seedOf.get(team.teamId) ?? team.rank) : null,
    score: team.points,
  });
  const field: BracketSide[] = [...seeds]
    .sort((a, b) => a.seed - b.seed)
    .map((entry) => ({
      id: entry.teamId,
      name: entry.name,
      short: entry.abbreviation || entry.name,
      logo: entry.logo ?? cfbLogo(entry.teamId),
      seed: entry.seed,
      score: null,
    }));
  const entries: BracketGame[] = pool
    .filter((game) => round.has(game.gameId))
    .map((game) => ({
      id: game.gameId,
      round: round.get(game.gameId)!,
      date: game.date,
      completed: game.completed,
      href: cfbGameHref(game.gameId),
      label: division === "fbs" ? bowlName(game.notes) : null,
      group: null,
      sides: [side(game.away), side(game.home)],
    }));
  return buildBracket({
    rounds,
    games: entries,
    expected: live && !finals.length ? expectedGames(division, season) : undefined,
    field: division === "fbs" && field.length ? field : undefined,
  });
}
