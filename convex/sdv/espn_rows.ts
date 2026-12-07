import { compactName } from "../../src/lib/convex-model";
import {
  currentMarkApplies,
  franchiseCode,
  franchiseId,
  franchisesIn,
  inFranchiseEra,
} from "../../src/lib/football/franchises";
import { footballTeamId } from "../../src/lib/football/ids";
import type { SourceRow } from "../nflverse/model";

/** Pure conversion of ESPN payloads (fetched through sportsdataverse) into the
 * source-row vocabulary the season model already consumes. No I/O, no clocks.
 * A missing or malformed observation stays missing; nothing here invents a zero. */

type Json = Record<string, unknown>;
const object = (value: unknown): Json | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const string = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const digits = (value: unknown): string | null => {
  const text = typeof value === "number" ? String(value) : string(value);
  return text && /^\d{1,12}$/.test(text) && Number(text) > 0 ? String(Number(text)) : null;
};
const count = (value: unknown): number | null => {
  const text = typeof value === "number" ? String(value) : string(value);
  return text && /^\d{1,4}$/.test(text) ? Number(text) : null;
};

export type EspnEvent = {
  id: string;
  /** Eastern calendar day of the game. */
  day: string;
  /** Eastern kickoff (HH:MM), or null when ESPN stores only a date. */
  time: string | null;
  season: number;
  /** 1 preseason, 2 regular season, 3 postseason. */
  type: 1 | 2 | 3;
  /** ESPN's own week number; absent before 1999. */
  week: number | null;
  status: string;
  completed: boolean;
  home: { id: string; score: number | null };
  away: { id: string; score: number | null };
};

const eastern = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** ESPN timestamps are UTC; schedules are published in Eastern wall time. A
 * midnight Eastern value is ESPN's date-only placeholder, not a kickoff. */
export function easternDate(iso: string): { day: string; time: string | null } {
  const instant = Date.parse(/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso) ? iso : `${iso}Z`);
  if (!Number.isFinite(instant)) throw new Error("ESPN_INVALID_DATE");
  const parts = Object.fromEntries(eastern.formatToParts(instant).map((p) => [p.type, p.value]));
  const time = `${parts.hour}:${parts.minute}`;
  return {
    day: `${parts.year}-${parts.month}-${parts.day}`,
    time: time === "00:00" ? null : time,
  };
}

/** One ESPN scoreboard payload → the events of exactly one season. Exhibitions
 * between non-franchise sides (the Pro Bowl's AFC and NFC) are not league games. */
export function scoreboardEvents(payload: unknown, season: number): EspnEvent[] {
  const events: EspnEvent[] = [];
  for (const raw of array(object(payload)?.events)) {
    const event = object(raw);
    const meta = object(event?.season);
    if (!event || !meta || meta.year !== season) continue;
    const type = meta.type;
    if (type !== 1 && type !== 2 && type !== 3) continue;
    const competition = object(array(event.competitions)[0]);
    const id = digits(event.id);
    const date = string(event.date);
    if (!competition || !id || !date) throw new Error("ESPN_EVENT_MALFORMED");
    const sides = array(competition.competitors).map((entry) => {
      const side = object(entry);
      const homeAway = side?.homeAway;
      if (!side || (homeAway !== "home" && homeAway !== "away"))
        throw new Error("ESPN_EVENT_MALFORMED");
      return {
        id: digits(object(side.team)?.id),
        homeAway,
        score: count(side.score),
      };
    });
    // A bracket slot whose participant is not decided yet ("TBD") names no team.
    if (sides.some((side) => side.id === null)) continue;
    const home = sides.find((side) => side.homeAway === "home") as
      | { id: string; score: number | null }
      | undefined;
    const away = sides.find((side) => side.homeAway === "away") as
      | { id: string; score: number | null }
      | undefined;
    if (sides.length !== 2 || !home || !away) throw new Error("ESPN_EVENT_MALFORMED");
    const status = object(object(event.status)?.type);
    const name = string(status?.name);
    if (!name) throw new Error("ESPN_EVENT_MALFORMED");
    const final = status?.completed === true && name === "STATUS_FINAL";
    // ESPN stores a result it does not hold as a 0–0 final. No NFL game has ended
    // scoreless since 1943, so that pair is a missing result, not a tie.
    const unrecorded = final && home.score === 0 && away.score === 0;
    const completed = final && !unrecorded && home.score !== null && away.score !== null;
    events.push({
      id,
      ...easternDate(date),
      season,
      type,
      week: count(object(event.week)?.number),
      status: unrecorded ? "STATUS_RESULT_UNRECORDED" : name,
      completed,
      home: { id: home.id, score: completed ? home.score : null },
      away: { id: away.id, score: completed ? away.score : null },
    });
  }
  return events;
}

const TYPE = { 1: "PRE", 2: "REG", 3: "POST" } as const;
const DAY = 86_400_000;
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY;
/** Tuesday-to-Monday windows: every NFL week, including Thursday, Saturday and
 * Monday games, falls inside one. 1970-01-06 was a Tuesday. */
const weekWindow = (day: string) => Math.floor((dayNumber(day) - 5) / 7);

export type HistoricalGame = {
  eventId: string;
  gameId: string;
  season: number;
  type: "REG" | "POST";
  week: number;
  home: string;
  away: string;
};
export type HistoricalSchedule = { rows: SourceRow[]; games: HistoricalGame[] };

/** ESPN records no week numbers before 1999. Regular-season weeks are counted
 * from the opening week on the calendar, so a cancelled week (the 1982 and 1987
 * strikes) leaves the same gap the league's own numbering has. Postseason rounds
 * continue after the last regular-season week, as NFLverse numbers them. */
export function historicalSchedule(events: EspnEvent[], season: number): HistoricalSchedule {
  if (!inFranchiseEra(season)) throw new Error("ESPN_SEASON_OUTSIDE_FRANCHISE_ERA");
  const league = new Map(franchisesIn(season));
  const played = new Map<string, EspnEvent>();
  for (const event of events) {
    if (event.season !== season || event.type === 1) continue;
    // All-star sides are not franchises; a franchise game needs both codes.
    if (!league.has(event.home.id) || !league.has(event.away.id)) continue;
    // A date outside the season's own months is a mislabelled record, not a game.
    const offset = dayNumber(event.day) - dayNumber(`${season}-08-01`);
    if (offset < 0 || offset > 230) continue;
    if (event.home.id === event.away.id) throw new Error("ESPN_EVENT_MALFORMED");
    if (played.has(event.id)) throw new Error("ESPN_DUPLICATE_EVENT");
    played.set(event.id, event);
  }
  const ordered = [...played.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || a.id.localeCompare(b.id),
  );
  const regular = ordered.filter((event) => event.type === 2);
  const post = ordered.filter((event) => event.type === 3);
  if (!regular.length) return { rows: [], games: [] };
  // ESPN's records before 1993 contain duplicated and mislabelled games with
  // results attached to the wrong matchup. Those seasons show a club playing
  // twice in one week, or more games than its peers; refuse the whole season
  // rather than publish any of it.
  const appearances = new Map<string, number>();
  const weekly = new Set<string>();
  for (const event of regular)
    for (const id of [event.home.id, event.away.id]) {
      const slot = `${weekWindow(event.day)}/${id}`;
      if (weekly.has(slot)) throw new Error(`ESPN_SCHEDULE_INTEGRITY:${season}`);
      weekly.add(slot);
      appearances.set(id, (appearances.get(id) ?? 0) + 1);
    }
  const counts = [...appearances.values()].sort((a, b) => a - b);
  const typical = counts[Math.floor(counts.length / 2)];
  if (counts.at(-1)! > typical || counts[0] < typical - 1)
    throw new Error(`ESPN_SCHEDULE_INTEGRITY:${season}`);
  const opening = weekWindow(regular[0].day);
  const lastRegular = Math.max(...regular.map((event) => weekWindow(event.day) - opening + 1));
  const rounds = [...new Set(post.map((event) => weekWindow(event.day)))].sort((a, b) => a - b);
  const rows: SourceRow[] = [];
  const games: HistoricalGame[] = [];
  const seen = new Set<string>();
  for (const event of ordered) {
    const week =
      event.type === 2
        ? weekWindow(event.day) - opening + 1
        : lastRegular + rounds.indexOf(weekWindow(event.day)) + 1;
    if (week < 1 || week > 30) throw new Error("ESPN_WEEK_OUT_OF_RANGE");
    const home = league.get(event.home.id)!;
    const away = league.get(event.away.id)!;
    const gameId = `${season}_${String(week).padStart(2, "0")}_${away}_${home}`;
    // The same pairing twice in one week is a duplicated ESPN record.
    if (seen.has(gameId)) continue;
    seen.add(gameId);
    const type = TYPE[event.type as 2 | 3];
    games.push({ eventId: event.id, gameId, season, type, week, home, away });
    rows.push({
      season: String(season),
      game_id: gameId,
      game_type: type,
      week: String(week),
      home_team: home,
      away_team: away,
      gameday: event.day,
      gametime: event.time ?? "",
      home_score: event.home.score === null ? "" : String(event.home.score),
      away_score: event.away.score === null ? "" : String(event.away.score),
      espn: event.id,
      ...(event.completed ? {} : { status: "Result not recorded by ESPN" }),
    });
  }
  return { rows, games };
}

/** ESPN's logo slug per franchise. A season's own abbreviation cannot name it:
 * the 1994 Oilers were "HOU", which is the Texans' logo today. */
const LOGO: Record<string, string> = {
  "1": "atl",
  "2": "buf",
  "3": "chi",
  "4": "cin",
  "5": "cle",
  "6": "dal",
  "7": "den",
  "8": "det",
  "9": "gb",
  "11": "ind",
  "12": "kc",
  "13": "lv",
  "14": "lar",
  "15": "mia",
  "16": "min",
  "17": "ne",
  "18": "no",
  "19": "nyg",
  "20": "nyj",
  "21": "phi",
  "22": "ari",
  "23": "pit",
  "24": "lac",
  "25": "sf",
  "26": "sea",
  "27": "tb",
  "29": "car",
  "30": "jax",
  "33": "bal",
};
/** Season-accurate team identity (ESPN's per-season team record) for each
 * franchise that the roster vocabulary names in this season. */
export function historicalTeamRows(teams: unknown[], season: number): SourceRow[] {
  const league = new Map(franchisesIn(season));
  const rows: SourceRow[] = [];
  const seen = new Set<string>();
  for (const raw of teams) {
    const team = object(raw);
    const id = digits(team?.id);
    const name = string(team?.displayName);
    if (!team || !id || !name) throw new Error("ESPN_TEAM_MALFORMED");
    const code = league.get(id);
    // All-star and placeholder sides are listed beside the franchises.
    if (!code) continue;
    if (seen.has(id)) throw new Error("ESPN_DUPLICATE_TEAM");
    seen.add(id);
    const logo = currentMarkApplies(id, season) ? LOGO[id] : undefined;
    rows.push({
      season: String(season),
      team_abbr: code,
      team_name: name,
      team_conf: "",
      team_division: "",
      team_logo_espn: logo ? `https://a.espncdn.com/i/teamlogos/nfl/500/${logo}.png` : "",
      team_color: string(team.color) ?? "",
      team_color2: string(team.alternateColor) ?? "",
    });
  }
  // The crosswalk and ESPN must name the same league, or team ids are unsafe.
  const missing = [...league.keys()].filter((id) => !seen.has(id));
  if (missing.length) throw new Error(`ESPN_FRANCHISE_MISMATCH:${season}:${missing.join(",")}`);
  return rows.sort((a, b) => a.team_abbr.localeCompare(b.team_abbr));
}

/** ESPN box score column → NFLverse weekly column(s). "a/b" and "a-b" cells
 * carry two observations. Unlisted ESPN columns (rates, longs) are not additive. */
const BOX: Record<string, Record<string, string | [string, string]>> = {
  passing: {
    "completions/passingAttempts": ["completions", "attempts"],
    passingYards: "passing_yards",
    passingTouchdowns: "passing_tds",
    interceptions: "passing_interceptions",
    "sacks-sackYardsLost": ["sacks_suffered", "sack_yards_lost"],
  },
  rushing: {
    rushingAttempts: "carries",
    rushingYards: "rushing_yards",
    rushingTouchdowns: "rushing_tds",
  },
  receiving: {
    receptions: "receptions",
    receivingYards: "receiving_yards",
    receivingTouchdowns: "receiving_tds",
    receivingTargets: "targets",
  },
  fumbles: { fumbles: "fumbles_total", fumblesLost: "fumbles_lost_total" },
  defensive: {
    soloTackles: "def_tackles_solo",
    sacks: "def_sacks",
    tacklesForLoss: "def_tackles_for_loss",
    passesDefended: "def_pass_defended",
    QBHits: "def_qb_hits",
    defensiveTouchdowns: "def_tds",
  },
  interceptions: {
    interceptions: "def_interceptions",
    interceptionYards: "def_interception_yards",
  },
  kickReturns: {
    kickReturns: "kickoff_returns",
    kickReturnYards: "kickoff_return_yards",
  },
  puntReturns: {
    puntReturns: "punt_returns",
    puntReturnYards: "punt_return_yards",
  },
  kicking: {
    "fieldGoalsMade/fieldGoalAttempts": ["fg_made", "fg_att"],
    "extraPointsMade/extraPointAttempts": ["pat_made", "pat_att"],
  },
  punting: {
    punts: "pt_att",
    puntYards: "pt_yards",
    puntsInside20: "pt_inside_20",
  },
};
/** Charting statistics ESPN reports as 0 for every player in games played before
 * the statistic was tracked. An all-zero column in one game is "not recorded". */
const TRACKED_LATER = new Set([
  "targets",
  "def_tackles_for_loss",
  "def_pass_defended",
  "def_qb_hits",
  "pt_inside_20",
]);
const numeric = (value: unknown): string | null => {
  const text = string(value);
  return text && /^-?\d+(?:\.\d+)?$/.test(text) ? String(Number(text)) : null;
};
const pair = (value: unknown): [string, string] | null => {
  const match = /^(-?\d+)[/-](-?\d+)$/.exec(string(value) ?? "");
  return match ? [String(Number(match[1])), String(Number(match[2]))] : null;
};

export type BoxAthlete = {
  espnId: string;
  first: string;
  last: string;
  team: string;
};
export type BoxScore = {
  playerStats: SourceRow[];
  teamStats: SourceRow[];
  athletes: BoxAthlete[];
};

/** One ESPN game summary → one weekly row per player and per team. Team totals
 * are the sum of the players' lines, exactly how NFLverse derives its team file.
 * `codeOf` names an ESPN team in the schedule's own vocabulary: the franchise
 * registry for 1970–1998, the schedule row's codes for a season in progress. */
export function boxScoreRows(
  summary: unknown,
  game: HistoricalGame,
  codeOf: (espnTeamId: string) => string | null = (id) => franchiseCode(id, game.season),
): BoxScore {
  const players = new Map<string, SourceRow>();
  const athletes = new Map<string, BoxAthlete>();
  for (const rawTeam of array(object(object(summary)?.boxscore)?.players)) {
    const side = object(rawTeam);
    const teamId = digits(object(side?.team)?.id);
    const team = teamId ? codeOf(teamId) : null;
    if (!side || !team || (team !== game.home && team !== game.away))
      throw new Error(`ESPN_BOX_TEAM_MISMATCH:${game.gameId}`);
    for (const rawCategory of array(side.statistics)) {
      const category = object(rawCategory);
      const mapping = BOX[string(category?.name) ?? ""];
      if (!category || !mapping) continue;
      const keys = array(category.keys).map(string);
      for (const rawAthlete of array(category.athletes)) {
        const line = object(rawAthlete);
        const person = object(line?.athlete);
        const espnId = digits(person?.id);
        // ESPN's "Team" line (for example a team sack) names no athlete.
        if (!line || !person || !espnId) continue;
        const first = string(person.firstName) ?? "";
        const last = string(person.lastName) ?? "";
        const key = `${team}/${espnId}`;
        let row = players.get(key);
        if (!row) {
          row = {
            season: String(game.season),
            season_type: game.type,
            week: String(game.week),
            game_id: game.gameId,
            team,
            opponent_team: team === game.home ? game.away : game.home,
            player_id: `espn-${espnId}`,
            espn_id: espnId,
            player_display_name: [first, last].filter(Boolean).join(" ") || "Unknown player",
            first_name: first,
            last_name: last,
          };
          players.set(key, row);
          athletes.set(key, { espnId, first, last, team });
        }
        const stats = array(line.stats);
        keys.forEach((name, index) => {
          const target = name ? mapping[name] : undefined;
          if (!target) return;
          if (Array.isArray(target)) {
            const values = pair(stats[index]);
            if (values) [row![target[0]], row![target[1]]] = values;
          } else {
            const value = numeric(stats[index]);
            if (value !== null) row![target] = value;
          }
        });
      }
    }
  }
  const playerStats = [...players.values()];
  for (const column of TRACKED_LATER) {
    const observed = playerStats.filter((row) => Object.hasOwn(row, column));
    if (observed.length && observed.every((row) => Number(row[column]) === 0))
      for (const row of observed) delete row[column];
  }
  const teams = new Map<string, SourceRow>();
  for (const row of playerStats) {
    let total = teams.get(row.team);
    if (!total) {
      total = {
        season: row.season,
        season_type: row.season_type,
        week: row.week,
        game_id: row.game_id,
        team: row.team,
        opponent_team: row.opponent_team,
      };
      teams.set(row.team, total);
    }
    for (const [column, value] of Object.entries(row)) {
      if (!ADDITIVE.has(column)) continue;
      total[column] = String(Number(total[column] ?? 0) + Number(value));
    }
  }
  return {
    playerStats: playerStats.sort((a, b) => a.player_id.localeCompare(b.player_id)),
    teamStats: [...teams.values()].sort((a, b) => a.team.localeCompare(b.team)),
    athletes: [...athletes.values()],
  };
}
const ADDITIVE = new Set(
  Object.values(BOX).flatMap((mapping) => Object.values(mapping).flatMap((target) => target)),
);

const PROVIDER_IDS = ["gsis_id", "gsis_it_id", "esb_id", "espn_id", "pfr_id"] as const;
const blank = (value: string | undefined) =>
  !value?.trim() || /^(?:NA|N\/A|NULL|NaN|\\N)$/i.test(value.trim());

/** Attach an ESPN athlete id to the season's roster record for the same person.
 * A link is made only on evidence local to one season: the same franchise, an
 * identical normalized first + last name, and exactly one candidate on each side.
 * Athletes that an existing NFLverse crosswalk already names are left to it.
 * Returns new rows; the input rows are never mutated. */
export function linkRosterAthletes(
  rosters: SourceRow[],
  players: SourceRow[],
  athletes: BoxAthlete[],
  season: number,
): { rosters: SourceRow[]; linked: number; unlinked: number } {
  const known = new Set<string>();
  for (const row of [...players, ...rosters])
    if (!blank(row.espn_id)) known.add(row.espn_id.trim());
  const unique = new Map<string, BoxAthlete>();
  for (const athlete of athletes) unique.set(`${athlete.team}/${athlete.espnId}`, athlete);
  const byName = new Map<string, BoxAthlete[]>();
  for (const athlete of unique.values()) {
    if (known.has(athlete.espnId)) continue;
    const name = compactName(`${athlete.first}${athlete.last}`);
    const franchise = franchiseId(athlete.team, season);
    if (!name || !franchise) continue;
    const key = `${franchise}/${name}`;
    byName.set(key, [...(byName.get(key) ?? []), athlete]);
  }
  const candidates = new Map<string, number[]>();
  rosters.forEach((row, index) => {
    if (!blank(row.espn_id)) return;
    const franchise = franchiseId(row.team ?? "", season);
    const name = compactName(
      blank(row.first_name) || blank(row.last_name)
        ? (row.full_name ?? "")
        : `${row.first_name}${row.last_name}`,
    );
    if (!franchise || !name) return;
    const key = `${franchise}/${name}`;
    candidates.set(key, [...(candidates.get(key) ?? []), index]);
  });
  const result = rosters.map((row) => row);
  // A traded player has one ESPN athlete id and a roster record per team. Two
  // records that carry different provider identities are different people, so
  // one athlete id is never attached to both.
  const claimed = new Map<string, string>();
  const providerKey = (row: SourceRow) =>
    PROVIDER_IDS.map((key) => (blank(row[key]) ? "" : row[key].trim())).join("|");
  let linked = 0;
  for (const [key, matches] of byName) {
    const rows = candidates.get(key) ?? [];
    const ids = new Set(matches.map((athlete) => athlete.espnId));
    if (rows.length !== 1 || ids.size !== 1) continue;
    const espnId = [...ids][0];
    const provider = providerKey(result[rows[0]]);
    const identified = provider.replaceAll("|", "") !== "";
    if (!identified && !result[rows[0]].source_record_id) continue;
    if (identified) {
      if (claimed.has(espnId) && claimed.get(espnId) !== provider) continue;
      claimed.set(espnId, provider);
    } else if (!claimed.has(espnId)) claimed.set(espnId, "");
    result[rows[0]] = { ...result[rows[0]], espn_id: espnId };
    linked++;
  }
  const linkedIds = new Set(claimed.keys());
  const unlinked = new Set(
    [...unique.values()]
      .filter((athlete) => !known.has(athlete.espnId) && !linkedIds.has(athlete.espnId))
      .map((athlete) => athlete.espnId),
  ).size;
  return { rosters: result, linked, unlinked };
}

/** Fill results NFLverse has not published yet from ESPN's scoreboard. Only a
 * final ESPN result for the same ESPN game id, with the same home and away
 * franchises, may complete a schedule row; nothing existing is overwritten. */
export function overlayScores(
  schedules: SourceRow[],
  events: EspnEvent[],
  season: number,
): { schedules: SourceRow[]; filled: number } {
  const byId = new Map(events.map((event) => [event.id, event]));
  let filled = 0;
  const result = schedules.map((row) => {
    if (Number(row.season) !== season || blank(row.espn)) return row;
    const event = byId.get(String(Number(row.espn)));
    if (!event) return row;
    let home: string, away: string;
    try {
      home = footballTeamId(row.home_team ?? "");
      away = footballTeamId(row.away_team ?? "");
    } catch {
      return row;
    }
    if (home !== event.home.id || away !== event.away.id) return row;
    if (!event.completed) {
      const status =
        event.status === "STATUS_POSTPONED"
          ? "Postponed"
          : event.status === "STATUS_CANCELED"
            ? "Canceled"
            : null;
      return status && blank(row.home_score) ? { ...row, status } : row;
    }
    if (!blank(row.home_score) || !blank(row.away_score)) return row;
    if (event.home.score === null || event.away.score === null) return row;
    filled++;
    return {
      ...row,
      home_score: String(event.home.score),
      away_score: String(event.away.score),
    };
  });
  return { schedules: result, filled };
}

/** A finished game of the season in progress whose box score the release
 * statistics do not hold yet, with the ESPN ids of its two sides. */
export type PendingGame = HistoricalGame & { homeId: string; awayId: string };
/** Most games one refresh reads a summary for: two full weeks. */
export const PENDING_BOX_SCORES = 32;

const weeklyKey = (type: string, week: unknown, team: unknown) =>
  `${type === "REG" ? "REG" : "POST"}/${Number(week)}/${String(team ?? "")
    .trim()
    .toUpperCase()}`;

/** Whether a season's weekly rows (player or team) already describe a game.
 * Rows name their game, or (older files) only the week and the team. */
export function weeklyCoverage(weekly: SourceRow[], season: number) {
  const covered = new Set<string>();
  for (const row of weekly) {
    if (!blank(row.season) && Number(row.season) !== season) continue;
    if (!blank(row.game_id)) covered.add(row.game_id.trim());
    else covered.add(weeklyKey(row.season_type ?? "", row.week, row.team ?? row.recent_team));
  }
  return (game: Pick<HistoricalGame, "gameId" | "type" | "week" | "home" | "away">) =>
    covered.has(game.gameId) ||
    covered.has(weeklyKey(game.type, game.week, game.home)) ||
    covered.has(weeklyKey(game.type, game.week, game.away));
}

/** Final games the weekly statistics have no row for. The release files are
 * rebuilt a few times a day, so a game that has just ended has a result (from
 * the overlay above) hours before it has a box score. Only a game ESPN reports
 * final under the schedule's own ESPN id, with the same home and away
 * franchises, qualifies; a game the release already covers is never touched,
 * so a release row and a summary row can never describe the same game. */
export function pendingBoxScores(
  schedules: SourceRow[],
  weekly: SourceRow[],
  events: EspnEvent[],
  season: number,
): PendingGame[] {
  const covered = weeklyCoverage(weekly, season);
  const byId = new Map(events.map((event) => [event.id, event]));
  const pending: { day: string; game: PendingGame }[] = [];
  for (const row of schedules) {
    if (Number(row.season) !== season || blank(row.espn) || blank(row.game_id)) continue;
    if (blank(row.home_score) || blank(row.away_score)) continue;
    const event = byId.get(String(Number(row.espn)));
    if (!event?.completed) continue;
    const week = Number(row.week);
    const kind = (row.game_type ?? "").trim().toUpperCase();
    // The weekly statistics hold no preseason.
    if (!kind || kind === "PRE") continue;
    const type = kind === "REG" ? "REG" : "POST";
    const home = (row.home_team ?? "").trim().toUpperCase();
    const away = (row.away_team ?? "").trim().toUpperCase();
    if (!Number.isInteger(week) || week < 1 || !home || !away) continue;
    try {
      if (footballTeamId(home) !== event.home.id || footballTeamId(away) !== event.away.id)
        continue;
    } catch {
      continue;
    }
    const game: PendingGame = {
      eventId: event.id,
      gameId: row.game_id.trim(),
      season,
      type,
      week,
      home,
      away,
      homeId: event.home.id,
      awayId: event.away.id,
    };
    if (!covered(game)) pending.push({ day: event.day, game });
  }
  // Newest first, so a cap keeps the games people are looking for.
  return pending
    .sort((a, b) => b.day.localeCompare(a.day) || a.game.gameId.localeCompare(b.game.gameId))
    .slice(0, PENDING_BOX_SCORES)
    .map((entry) => entry.game);
}

/** Stable summary of the ESPN facts that can change a current-season projection. */
export function scoreboardDigestInput(events: EspnEvent[]): string {
  return JSON.stringify(
    events
      .filter((event) => event.completed || /POSTPONED|CANCELED/.test(event.status))
      .map((event) => [event.id, event.status, event.home.score, event.away.score])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  );
}
