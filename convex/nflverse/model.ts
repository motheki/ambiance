import type {
  Coverage,
  FootballMetric,
  GameProfile,
  NflGame,
  NflPlayer,
  NflSource,
  NflTeam,
  TeamProfile,
} from "../../src/lib/nfl-types";
import {
  compactName,
  statisticsKey,
  type PlayerDetailView,
  type SeasonView,
  type StatisticRow,
} from "../../src/lib/convex-model";
import { QUESTION_METRICS } from "../../src/lib/nfl-question-catalog";
import { relevantMetrics } from "../../src/lib/football/position-metrics";
import {
  FRANCHISE_ERA,
  currentMarkApplies,
  currentTeamId,
  franchiseAbbreviation,
  teamNameIn,
} from "../../src/lib/football/franchises";
import { MAX_PLAYERS } from "../native";
import {
  addCandidate,
  identities,
  teamAbbreviation,
  teamId as sourceTeamId,
  uniqueAliases,
} from "./model_identity";
import {
  hasInputs,
  cachedMetric,
  metric,
  passingRating,
  playerTotals as makePlayerTotals,
  sumMetrics as makeSumMetrics,
  valueOf,
  weeklyMetrics,
} from "./model_metrics";
import {
  espnId,
  gameDate,
  gsisId,
  height,
  integer,
  number,
  seasonType,
  text,
  typeNumber,
} from "./model_values";

export type SourceRow = Record<string, string>;
/** Internal additive inputs. A rate is valid only when every appearance has its inputs. */
export type PlayerAggregate = {
  playerId: string;
  seasonType: number;
  scopeTeam: string;
  games: number;
  metrics: FootballMetric[];
  completeKeys: string[];
};
/** Private observations, never player identities, appearances, or team totals. */
export type UnattributedPlayerStats = {
  gameId: string;
  teamId: string | null;
  playerId: string | null;
  /** Zero-based ordinal in the decoded sourceDataset array, before filtering. */
  sourceRowOrdinal: number;
  sourcePlayerId: string | null;
  sourceDataset: "playerStats" | "teamStats";
  reasons: (
    | "missing-player-id"
    | "sentinel-player-id"
    | "invalid-player-id"
    | "team-player"
    | "missing-team"
  )[];
  /** Original identity/linkage evidence, including blank values, never a crosswalk. */
  sourceIdentity: SourceRow;
  metrics: FootballMetric[];
};
export type SeasonProjection = {
  season: SeasonView & {
    unattributedPlayerStats: number;
    unattributedTeamStats: number;
  };
  unattributed: UnattributedPlayerStats[];
  teams: TeamProfile[];
  games: GameProfile[];
  details: { playerId: string; detail: PlayerDetailView }[];
  names: { playerId: string; searchName: string }[];
  aliases: { kind: "player" | "game"; alias: string; target: string }[];
  players: NflPlayer[];
  statistics: Record<string, StatisticRow[]>;
  aggregates: PlayerAggregate[];
  excludedAnonymousStatRows: number;
};
export type SeasonInput = {
  season: number;
  retrievedAt: string;
  teams: SourceRow[];
  players: SourceRow[];
  rosters: SourceRow[];
  schedules: SourceRow[];
  playerStats: SourceRow[];
  teamStats: SourceRow[];
  plays?: SourceRow[];
  sources: NflSource[];
};
type Appearance = {
  row: SourceRow;
  game: NflGame;
  team: string;
  metrics: FootballMetric[];
};
function weeklyIdentity(row: SourceRow): SourceRow {
  return Object.fromEntries(
    [
      "season",
      "season_type",
      "game_type",
      "week",
      "game_id",
      "team",
      "recent_team",
      "opponent_team",
      "opponent",
      "player_id",
      "gsis_id",
      "espn_id",
      "pfr_id",
      "gsis_it_id",
      "esb_id",
      "source_record_id",
      "player_name",
      "player_display_name",
      "full_name",
      "display_name",
      "name",
      "first_name",
      "last_name",
      "position",
      "position_group",
      "headshot_url",
      "headshot",
      "birth_date",
      "jersey_number",
      "height",
      "weight",
      "college",
      "college_name",
      "status",
    ]
      .filter((key) => Object.hasOwn(row, key))
      .map((key) => [key, row[key]]),
  );
}
const compareGames = (a: NflGame, b: NflGame) =>
  a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
const comparePlayers = (a: NflPlayer, b: NflPlayer) =>
  a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
function insertUnique<T>(map: Map<string, T>, key: string, value: T, label: string) {
  if (map.has(key)) throw new Error(`Duplicate ${label}: ${key}`);
  map.set(key, value);
}
function claim(set: Set<string>, key: string, label: string) {
  if (set.has(key)) throw new Error(`Duplicate ${label}: ${key}`);
  set.add(key);
}

/**
 * Pure, one-season projection of canonical NFLverse WEEK observations. The caller
 * owns source parsing, fetching, source receipts, persistence and cross-season views.
 * `sources` must describe these inputs; retain their original URLs/licenses/times.
 * Optional PBP is supported, but no NGS/PFR, snaps, draft/combine or name-only
 * historical identity inference is supplied by this API. Never invent those stats.
 */
export function buildSeason(input: SeasonInput): SeasonProjection {
  return consumeSeason({ ...input });
}

/**
 * Action-only ownership variant: release source arrays as their last use passes.
 * Mutates only this top-level container, never its arrays/rows. The runner passes
 * a shallow copy, so callers retaining the fetched input still see unchanged data.
 */
export function consumeSeason(
  input: SeasonInput,
  options: { statistics?: boolean } = {},
): SeasonProjection {
  const iterator = projectSeason(input, options);
  let next = iterator.next();
  while (!next.done) next = iterator.next();
  return next.value;
}
/** The action yields between bounded groups of players so released source rows
 * can be reclaimed during modeling, not after a long synchronous phase. */
export async function consumeSeasonAsync(
  input: SeasonInput,
  options: { statistics?: boolean },
  pause: () => Promise<void>,
): Promise<SeasonProjection> {
  const iterator = projectSeason(input, options);
  let next = iterator.next();
  while (!next.done) {
    await pause();
    next = iterator.next();
  }
  return next.value;
}
function* projectSeason(
  input: SeasonInput,
  options: { statistics?: boolean },
): Generator<void, SeasonProjection> {
  let progress = 0;
  const year = input.season;
  const teamId = (value: string | undefined) => sourceTeamId(value, year);
  const makeMetric = options.statistics === false ? cachedMetric() : metric;
  const readMetrics = (row: SourceRow, team = false) => weeklyMetrics(row, team, makeMetric);
  const sumMetrics = (rows: FootballMetric[][]) => makeSumMetrics(rows, makeMetric);
  const playerTotals = (player: NflPlayer, rows: FootballMetric[][]) =>
    makePlayerTotals(player, rows, makeMetric);
  if (!Number.isInteger(year) || year < 1920 || year > 2200)
    throw new Error("Invalid projection season");
  if (!Number.isFinite(Date.parse(input.retrievedAt))) throw new Error("Invalid retrieval time");
  const sources = input.sources.map((source) => ({ ...source }));
  const inSeason = (row: SourceRow) =>
    text(row.season) === null || integer(row.season, "source season") === year;
  const rosterRows = input.rosters.filter(inSeason);
  let identity: ReturnType<typeof identities> | null = identities([
    ...input.players,
    ...input.rosters,
  ]);
  const teams = new Map<string, NflTeam>();
  const teamRows = new Map<string, SourceRow>();
  for (const row of input.teams) {
    const abbr = text(row.team_abbr)?.toUpperCase();
    if (abbr) insertUnique(teamRows, abbr, row, "team abbreviation");
  }
  function observeTeam(raw: string | undefined, required = false): string | null {
    const id = teamId(raw);
    if (!id) {
      if (required) throw new Error(`Missing or invalid team: ${raw ?? "missing"}`);
      return null;
    }
    if (!teams.has(id)) {
      const abbr = text(raw)!.toUpperCase();
      // The current colors/logos directory cannot label historical roster codes;
      // only a team record observed for this very season may name one.
      const seasonal = teamRows.get(abbr);
      const row =
        year < 1999
          ? text(seasonal?.season) !== null && number(seasonal?.season) === year
            ? seasonal
            : undefined
          : (seasonal ?? [...teamRows.values()].find((t) => teamId(t.team_abbr) === id));
      // Before the franchise era no source names a club, and a surviving one
      // is the same franchise under an older name: the registry names it and
      // today's record lends only its mark and colors, never its division.
      const today =
        year < FRANCHISE_ERA.from && /^\d+$/.test(id)
          ? (teamRows.get(franchiseAbbreviation(id) ?? "") ??
            [...teamRows.values()].find((t) => currentTeamId(t.team_abbr ?? "") === id))
          : undefined;
      teams.set(id, {
        id,
        name: teamNameIn(id, year) ?? text(row?.team_name) ?? `${abbr} (source team)`,
        abbreviation: teamAbbreviation(abbr, year),
        conference: text(row?.team_conf),
        division: text(row?.team_division),
        logo:
          text(row?.team_logo_espn) ??
          (currentMarkApplies(id, year) ? text(today?.team_logo_espn) : null),
        color: text(row?.team_color) ?? text(today?.team_color),
        alternateColor: text(row?.team_color2) ?? text(today?.team_color2),
      });
    }
    return id;
  }

  const gameMap = new Map<string, NflGame>();
  const scheduleIndex = new Map<string, NflGame[]>();
  const gameAliasCandidates = new Map<string, Set<string>>();
  for (const row of input.schedules) {
    const alias = espnId(row.espn);
    const native = text(row.game_id);
    if (alias && native) addCandidate(gameAliasCandidates, alias, native);
    if (!inSeason(row)) continue;
    if (
      !native ||
      !/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/.test(native) ||
      +native.slice(0, 4) !== year
    )
      throw new Error("Invalid native schedule game_id");
    const type = seasonType(row.game_type);
    const week = integer(row.week, "schedule week");
    if (week < 1 || week > 30) throw new Error("Invalid schedule week");
    const homeTeam = observeTeam(row.home_team, true)!;
    const awayTeam = observeTeam(row.away_team, true)!;
    if (homeTeam === awayTeam) throw new Error(`Schedule teams collide: ${native}`);
    const parts = native.split("_");
    if (+parts[1] !== week || teamId(parts[2]) !== awayTeam || teamId(parts[3]) !== homeTeam)
      throw new Error(`Schedule game_id disagrees with week/teams: ${native}`);
    const homeScore = number(row.home_score),
      awayScore = number(row.away_score);
    const completed = homeScore !== null && awayScore !== null;
    const game: NflGame = {
      id: native,
      season: year,
      week,
      seasonType: type,
      date: gameDate(row.gameday, row.gametime),
      homeTeam,
      awayTeam,
      homeScore,
      awayScore,
      completed,
      status: completed ? "Final" : (text(row.status) ?? "Scheduled / result unavailable"),
    };
    insertUnique(gameMap, native, game, "schedule game_id");
    for (const team of [homeTeam, awayTeam]) {
      const key = `${type}/${week}/${team}`;
      if (!scheduleIndex.has(key)) scheduleIndex.set(key, []);
      scheduleIndex.get(key)!.push(game);
    }
  }
  const games = [...gameMap.values()].sort(compareGames);
  if (games.length > 600) throw new Error("Season exceeds 600 games");
  function scheduled(row: SourceRow, team: string | null): NflGame {
    const id = text(row.game_id);
    const type = text(row.season_type) ?? text(row.game_type);
    const week = text(row.week) === null ? null : integer(row.week, "weekly week");
    const matches = id
      ? [gameMap.get(id)].filter((g): g is NflGame => !!g)
      : (scheduleIndex.get(`${seasonType(type ?? undefined)}/${week}/${team}`) ?? []);
    if (matches.length !== 1)
      throw new Error(
        `Missing or ambiguous schedule for weekly row: ${id ?? `${type}/${week}/${team}`}`,
      );
    const game = matches[0];
    if (
      (team !== null && ![game.homeTeam, game.awayTeam].includes(team)) ||
      (type !== null && seasonType(type) !== game.seasonType) ||
      (week !== null && week !== game.week)
    )
      throw new Error(`Weekly identity disagrees with schedule: ${game.id}`);
    const opponent = text(row.opponent_team) ?? text(row.opponent);
    if (
      opponent &&
      (team === null
        ? ![game.homeTeam, game.awayTeam].includes(teamId(opponent) ?? "")
        : teamId(opponent) !== (team === game.homeTeam ? game.awayTeam : game.homeTeam))
    )
      throw new Error(`Weekly opponent disagrees with schedule: ${game.id}`);
    return game;
  }

  const rosters = new Map<string, SourceRow[]>();
  const bios = new Map<string, SourceRow[]>();
  const appearances = new Map<string, Appearance[]>();
  const memberships = new Map<string, Set<string>>();
  function member(id: string, team: string | null) {
    if (!memberships.has(id)) memberships.set(id, new Set());
    if (team) memberships.get(id)!.add(team);
  }
  for (const row of rosterRows) {
    const id = identity.resolve(row);
    // A silent omission or a name-based guess would corrupt roster/search history.
    if (!id)
      throw new Error(
        "Roster identity unavailable or ambiguous; requires a provider ID or validated local roster observation",
      );
    // A person known only by a local id may be on several teams' rosters in a
    // season, once each. A second record for the same team is not a trade.
    if (
      id.startsWith("roster-") &&
      rosters.get(id)?.some((seen) => text(seen.team) === text(row.team))
    )
      throw new Error(`Duplicate roster observation identity: ${id}`);
    if (!rosters.has(id)) rosters.set(id, []);
    rosters.get(id)!.push(row);
    member(id, observeTeam(row.team));
  }
  const playerWeekly = new Set<string>();
  const playerGames = new Set<string>();
  // Kept in the projection API for compatibility; no source observations are dropped.
  const excludedAnonymousStatRows = 0;
  const unattributed: UnattributedPlayerStats[] = [];
  for (const [sourceRowOrdinal, row] of input.playerStats.entries()) {
    if (!inSeason(row)) continue;
    const sourcePlayerId = text(row.player_id);
    const teamPlayer = [
      "player_name",
      "player_display_name",
      "full_name",
      "display_name",
      "name",
    ].some((key) => text(row[key])?.toLowerCase() === "team");
    // Even a populated unsupported ID (e.g. 2000 XX-0000001) is retained as
    // evidence, never turned into a player or resolved by a similar name. An
    // ESPN box score line names its athlete by ESPN id, which resolves through
    // the same crosswalk as every roster and directory record.
    const id = teamPlayer
      ? null
      : (gsisId(row.player_id) ??
        (espnId(row.espn_id) !== null && text(row.player_id) === `espn-${espnId(row.espn_id)}`
          ? identity.resolve({ espn_id: row.espn_id })
          : null));
    const rawTeam = text(row.team) ?? text(row.recent_team);
    const team = rawTeam === null ? null : observeTeam(rawTeam, true)!;
    // A blank team needs an explicit valid game_id. Do not infer its side from an
    // opponent, roster membership or a player's other games (e.g. 1999 Steve Bono).
    const game = scheduled(row, team);
    if (!id || team === null) {
      const reasons: UnattributedPlayerStats["reasons"] = [];
      if (!id)
        reasons.push(
          teamPlayer
            ? "team-player"
            : sourcePlayerId === "0"
              ? "sentinel-player-id"
              : sourcePlayerId === null
                ? "missing-player-id"
                : "invalid-player-id",
        );
      if (team === null) reasons.push("missing-team");
      unattributed.push({
        gameId: game.id,
        teamId: team,
        playerId: id,
        sourceRowOrdinal,
        sourcePlayerId,
        sourceDataset: "playerStats",
        reasons,
        sourceIdentity: weeklyIdentity(row),
        metrics: readMetrics(row),
      });
      continue;
    }
    claim(playerWeekly, `${game.seasonType}/${game.week}/${id}`, "player weekly identity");
    claim(playerGames, `${game.id}/${id}`, "game player identity");
    if (!appearances.has(id)) appearances.set(id, []);
    // Decode on demand instead of retaining every full-category metric object
    // for all weekly rows. Each player scope has at most 40 appearances; game
    // profiles retain only their position-relevant metrics.
    appearances.get(id)!.push({
      row,
      team,
      game,
      get metrics() {
        return readMetrics(row);
      },
    });
    member(id, team);
  }
  for (const row of input.players) {
    const id = identity.resolve(row);
    if (!id || (!memberships.has(id) && number(row.last_season) !== year)) continue;
    if (!bios.has(id)) bios.set(id, []);
    bios.get(id)!.push(row);
    // Global player metadata must not supply today's team/status to a past year.
    member(id, number(row.last_season) === year ? observeTeam(row.latest_team) : null);
  }
  const playerAliases = identity.aliases.filter((a) => memberships.has(a.target));
  // The all-history crosswalk is no longer needed once seasonal bios resolve.
  identity = null;
  input.players = [];
  input.rosters = [];
  input.playerStats = [];
  playerWeekly.clear();
  playerGames.clear();
  yield;
  for (const rows of appearances.values()) {
    rows.sort((a, b) => compareGames(a.game, b.game));
    if (rows.length > 40) throw new Error("Player exceeds 40 seasonal appearances");
  }
  const basePlayers = new Map<string, NflPlayer>();
  for (const id of [...memberships.keys()].sort()) {
    if (++progress % 128 === 0) yield;
    const games = appearances.get(id) ?? [];
    const roster = [...(rosters.get(id) ?? [])].sort(
      (a, b) =>
        (number(b.week) ?? 0) - (number(a.week) ?? 0) ||
        (text(a.team) ?? "").localeCompare(text(b.team) ?? ""),
    );
    const directory = bios.get(id) ?? [];
    const candidates = [...roster, ...[...games].reverse().map((a) => a.row), ...directory];
    const firstText = (...keys: string[]) => {
      for (const row of candidates)
        for (const key of keys) if (text(row[key]) !== null) return text(row[key]);
      return null;
    };
    const firstNumber = (key: string, valid: (n: number) => boolean) => {
      for (const row of candidates) {
        const value = number(row[key]);
        if (value !== null && valid(value)) return value;
      }
      return null;
    };
    const last = games.at(-1);
    const datedRoster = roster.find(
      (r) => (number(r.week) ?? 0) >= (last?.game.week ?? 0) && text(r.week),
    );
    const rosterTeams = new Set(
      roster.map((r) => teamId(r.team)).filter((t): t is string => t !== null),
    );
    const team =
      (datedRoster ? teamId(datedRoster.team) : null) ??
      last?.team ??
      (rosterTeams.size === 1 ? [...rosterTeams][0] : null) ??
      (directory.find((r) => number(r.last_season) === year)?.latest_team
        ? teamId(directory.find((r) => number(r.last_season) === year)!.latest_team)
        : null);
    const currentDirectory = directory.filter((r) => number(r.last_season) === year);
    const seasonBio = [...roster, ...currentDirectory];
    const heightValue = firstNumber("height", (n) => n >= 48 && n <= 96);
    basePlayers.set(id, {
      id,
      season: year,
      name:
        firstText("full_name", "player_display_name", "display_name", "player_name") ??
        "Unknown player",
      position: firstText("position") ?? "UNK",
      team,
      jersey:
        seasonBio
          .map((r) => number(r.jersey_number))
          .find((n) => n !== null && Number.isInteger(n) && n >= 0) ?? null,
      height: height(heightValue === null ? undefined : String(heightValue)),
      weight: firstNumber("weight", (n) => n > 0),
      college: firstText("college", "college_name"),
      headshot: firstText("headshot_url", "headshot"),
      status: seasonBio.map((r) => text(r.status)).find((s) => s !== null) ?? null,
      games: null,
      passingYards: null,
      passingTds: null,
      interceptions: null,
      rushingYards: null,
      rushingTds: null,
      receivingYards: null,
      receivingTds: null,
      receptions: null,
      targets: null,
      fantasyPoints: null,
      rating: null,
    });
  }
  rosters.clear();
  bios.clear();
  rosterRows.length = 0;
  const players = [...basePlayers.values()]
    .map((p) =>
      playerTotals(
        p,
        (appearances.get(p.id) ?? [])
          .filter((a) => a.game.seasonType === "REG")
          .map((a) => a.metrics),
      ),
    )
    .sort(comparePlayers);
  if (players.length > MAX_PLAYERS) throw new Error(`Season exceeds ${MAX_PLAYERS} players`);

  const profiles = new Map<string, GameProfile>(
    games.map((game) => [
      game.id,
      {
        game,
        teams: [teams.get(game.homeTeam)!, teams.get(game.awayTeam)!],
        playerStats: [],
        teamStats: [],
        plays: [],
        sources,
      },
    ]),
  );
  for (const [id, rows] of appearances)
    for (const row of rows) {
      profiles.get(row.game.id)!.playerStats.push({
        player: { ...basePlayers.get(id)!, team: row.team },
        metrics: relevantMetrics(row.metrics, basePlayers.get(id)!.position),
      });
    }
  const teamAppearances = new Map<string, Appearance[]>();
  const teamWeekly = new Set<string>();
  for (const [sourceRowOrdinal, row] of input.teamStats.entries()) {
    if (!inSeason(row)) continue;
    const rawTeam = text(row.team);
    const team = rawTeam === null ? null : observeTeam(rawTeam, true)!;
    const game = scheduled(row, team);
    if (team === null) {
      unattributed.push({
        gameId: game.id,
        teamId: null,
        playerId: null,
        sourceDataset: "teamStats",
        sourceRowOrdinal,
        sourcePlayerId: null,
        reasons: ["missing-team"],
        sourceIdentity: weeklyIdentity(row),
        metrics: readMetrics(row, true),
      });
      continue;
    }
    claim(teamWeekly, `${game.seasonType}/${game.week}/${team}`, "team weekly identity");
    const metrics = readMetrics(row, true);
    if (!teamAppearances.has(team)) teamAppearances.set(team, []);
    teamAppearances.get(team)!.push({ row, game, team, metrics });
    profiles.get(game.id)!.teamStats.push({ teamId: team, metrics });
  }
  input.teamStats = [];
  input.schedules = [];
  input.teams = [];
  scheduleIndex.clear();
  const playIds = new Set<string>();
  for (const row of input.plays ?? []) {
    if (!inSeason(row)) continue;
    const id = text(row.game_id);
    const profile = id ? profiles.get(id) : undefined;
    // An all-season PBP file may include other years, but never orphan this year's plays.
    if (!profile) throw new Error(`Play has no schedule: ${id ?? "missing"}`);
    if (text(row.season_type) && seasonType(row.season_type) !== profile.game.seasonType)
      throw new Error(`Play season type disagrees with schedule: ${id}`);
    const playId = integer(row.play_id, "play_id");
    claim(playIds, `${id}/${playId}`, "play identity");
    if (number(row.play_deleted) === 1) continue;
    profile.plays.push({
      id: String(playId),
      text: text(row.desc) ?? "",
      period: number(row.qtr),
      clock: text(row.time),
      scoringPlay:
        [
          row.touchdown,
          row.safety,
          row.defensive_two_point_conv,
          row.defensive_extra_point_conv,
        ].some((v) => number(v) === 1) ||
        row.field_goal_result === "made" ||
        row.extra_point_result === "good" ||
        row.two_point_conv_result === "success",
    });
  }
  input.plays = [];
  playIds.clear();
  basePlayers.clear();
  yield;
  for (const profile of profiles.values()) {
    profile.plays.sort((a, b) => +a.id - +b.id);
    profile.playerStats.sort(
      (a, b) =>
        (a.player.team ?? "").localeCompare(b.player.team ?? "") ||
        a.player.id.localeCompare(b.player.id),
    );
    profile.teamStats.sort((a, b) => a.teamId.localeCompare(b.teamId));
    if (profile.plays.length > 1000 || profile.playerStats.length > 200)
      throw new Error(`Game projection exceeds contract: ${profile.game.id}`);
  }
  const coverage: Coverage[] = ["PRE", "REG", "POST"].map((type) => {
    const observed = [...profiles.values()].filter((p) => p.game.seasonType === type);
    return {
      season: year,
      seasonType: typeNumber(type),
      status: observed.length ? "partial" : "unavailable",
      // Count of observed schedule rows, not a guarantee of a complete upstream season.
      expectedGames: observed.length || null,
      importedGames: observed.length,
      gamesWithBoxscore: observed.filter(
        (p) =>
          p.playerStats.some((s) => s.metrics.some((m) => m.value !== null)) ||
          p.teamStats.some((s) => s.metrics.some((m) => m.value !== null)),
      ).length,
      gamesWithPlays: observed.filter((p) => p.plays.length > 0).length,
    };
  });
  const details: SeasonProjection["details"] = [];
  const teamProfiles: TeamProfile[] = [];
  for (const player of players) {
    if (++progress % 128 === 0) yield;
    const rows = appearances.get(player.id) ?? [];
    const regular = rows.filter((a) => a.game.seasonType === "REG").map((a) => a.metrics);
    const detail: PlayerDetailView = {
      metrics: relevantMetrics(
        [...sumMetrics(regular), ...passingRating(regular)],
        player.position,
      ),
      gameStats: rows.map((a) => ({
        gameId: a.game.id,
        date: a.game.date,
        season: year,
        // Reuse the immutable per-game metrics instead of retaining a second
        // decoded metric graph for every appearance in the season.
        metrics: profiles.get(a.game.id)!.playerStats.find((s) => s.player.id === player.id)!
          .metrics,
      })),
      games: rows.map((a) => a.game),
      sources,
    };
    details.push({ playerId: player.id, detail });
  }
  for (const team of teams.values()) {
    const teamGames = games.filter((g) => g.homeTeam === team.id || g.awayTeam === team.id);
    const completed = teamGames.filter((g) => g.seasonType === "REG" && g.completed);
    const record: Record<string, number> = {
      games: completed.length,
      wins: 0,
      losses: 0,
      ties: 0,
      points_for: 0,
      points_against: 0,
    };
    for (const game of completed) {
      const [forTeam, against] =
        game.homeTeam === team.id
          ? [game.homeScore!, game.awayScore!]
          : [game.awayScore!, game.homeScore!];
      record[forTeam > against ? "wins" : forTeam < against ? "losses" : "ties"]++;
      record.points_for += forTeam;
      record.points_against += against;
    }
    const profile: TeamProfile = {
      team,
      season: year,
      rosterStatsScope: "team",
      seasonHistory: [],
      historyCoverage: "partial",
      players: players
        .filter((p) => memberships.get(p.id)?.has(team.id))
        .map((p) =>
          playerTotals(
            { ...p, team: team.id },
            (appearances.get(p.id) ?? [])
              .filter((a) => a.team === team.id && a.game.seasonType === "REG")
              .map((a) => a.metrics),
          ),
        ),
      games: teamGames,
      metrics: [
        ...Object.entries(record).map(([key, value]) =>
          metric("record", key, completed.length ? value : null, key.replaceAll("_", " ")),
        ),
        ...sumMetrics(
          (teamAppearances.get(team.id) ?? [])
            .filter((a) => a.game.seasonType === "REG")
            .map((a) => a.metrics),
        ),
      ],
      coverage,
      sources,
    };
    teamProfiles.push(profile);
  }

  teamAppearances.clear();
  memberships.clear();
  const statistics: Record<string, StatisticRow[]> = {};
  const aggregates: PlayerAggregate[] = [];
  for (const player of players) {
    if (++progress % 128 === 0) yield;
    for (const type of ["REG", "POST"]) {
      const observed = (appearances.get(player.id) ?? []).filter((a) => a.game.seasonType === type);
      if (!observed.length) continue;
      const scopes = [null, ...new Set(observed.map((a) => a.team))];
      for (const scope of scopes) {
        const weekly = observed
          .filter((a) => scope === null || a.team === scope)
          .map((a) => a.metrics);
        const totals = sumMetrics(weekly);
        const abbr = scope === null ? "" : teams.get(scope)!.abbreviation!;
        aggregates.push({
          playerId: player.id,
          seasonType: typeNumber(type),
          scopeTeam: abbr,
          games: weekly.length,
          metrics: totals,
          completeKeys: totals
            .filter((m) => weekly.every((row) => valueOf(row, m.key, m.category) !== null))
            .map((m) => `${m.category}/${m.key}`),
        });
        // Production derives query observations from compact canonical totals.
        // Keep this compatibility expansion for pure model/source consumers only.
        if (options.statistics === false) continue;
        for (const m of QUESTION_METRICS) {
          if (m.source === "enrichment") continue;
          let value = valueOf(totals, m.observedKey, m.category);
          if (value === null) continue;
          let qualified = true;
          if (m.denominator) {
            const denominator = valueOf(totals, m.denominator, m.category);
            if (
              denominator === null ||
              denominator <= 0 ||
              !hasInputs(weekly, m.category, [m.observedKey, m.denominator])
            )
              continue;
            value = (value / denominator) * (m.multiplier ?? 1);
            qualified = denominator >= (m.minimumSamples ?? 1);
          }
          if (!Number.isFinite(value)) throw new Error(`Non-finite statistic: ${m.key}`);
          const key = statisticsKey(m.key, year, typeNumber(type), abbr);
          (statistics[key] ??= []).push({
            playerId: player.id,
            name: player.name,
            position: player.position,
            season: year,
            team: abbr || (player.team ? (teams.get(player.team)?.abbreviation ?? null) : null),
            value,
            perGame: value / weekly.length,
            qualified,
          });
        }
      }
    }
    appearances.delete(player.id);
  }
  yield;
  for (const rows of Object.values(statistics))
    rows.sort((a, b) => a.name.localeCompare(b.name) || a.playerId.localeCompare(b.playerId));
  const names = players.map((player) => {
    const tokens = new Set([
      compactName(player.name),
      ...player.name.split(/[^\p{L}\p{N}]+/u).map(compactName),
    ]);
    return {
      playerId: player.id,
      searchName: [...tokens].filter(Boolean).join(" "),
    };
  });
  return {
    season: {
      season: year,
      coverage,
      sources,
      updatedAt: input.retrievedAt,
      unattributedPlayerStats: unattributed.filter((row) => row.sourceDataset === "playerStats")
        .length,
      unattributedTeamStats: unattributed.filter((row) => row.sourceDataset === "teamStats").length,
    },
    unattributed,
    teams: teamProfiles.sort((a, b) => a.team.id.localeCompare(b.team.id)),
    games: [...profiles.values()],
    details,
    players,
    names,
    statistics,
    aggregates,
    excludedAnonymousStatRows,
    aliases: [
      ...playerAliases.map((a) => ({ kind: "player" as const, ...a })),
      ...uniqueAliases(gameAliasCandidates)
        .filter((a) => gameMap.has(a.target))
        .map((a) => ({ kind: "game" as const, ...a })),
    ],
  };
}
