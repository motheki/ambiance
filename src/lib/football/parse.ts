import type {
  FootballMetric,
  GameProfile,
  NflGame,
  NflPlayer,
  NflTeam,
} from "../nfl-types";
import { NflError } from "../nflread";
import { espnId, list, record, text } from "./espn";
const obj = (value: unknown) =>
  value === undefined || value === null ? {} : record(value);
export function numeric(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (
    typeof value !== "string" ||
    !/^-?\d+(?:\.\d+)?$/.test(value.replaceAll(",", ""))
  )
    return null;
  const n = Number(value.replaceAll(",", ""));
  return Number.isFinite(n) ? n : null;
}
export function image(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname === "a.espncdn.com" &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export function parseTeam(input: unknown): NflTeam {
  const t = record(input);
  const color = (value: unknown) =>
    typeof value === "string" && /^[\da-f]{6}$/i.test(value)
      ? `#${value}`
      : null;
  return {
    id: espnId(t.id),
    name: text(t.displayName) ?? text(t.name) ?? "Unknown team",
    abbreviation: text(t.abbreviation) ?? undefined,
    conference: null,
    division: null,
    logo: image(t.logo) ?? image(obj(list(t.logos)[0]).href),
    color: color(t.color),
    alternateColor: color(t.alternateColor),
  };
}
export function parseTeams(input: unknown): NflTeam[] {
  const sports = list(record(input).sports);
  const leagues = list(obj(sports[0]).leagues);
  const teams = list(obj(leagues[0]).teams).map((t) =>
    parseTeam(record(t).team),
  );
  if (
    !teams.length ||
    teams.length > 64 ||
    new Set(teams.map((t) => t.id)).size !== teams.length
  )
    throw new NflError("SOURCE_TEAMS");
  return teams;
}
export function parsePlayer(
  input: unknown,
  season: number,
  team: string | null,
): NflPlayer {
  const a = record(input);
  return {
    id: espnId(a.id),
    name: text(a.displayName) ?? text(a.fullName) ?? "Unknown player",
    position: text(obj(a.position).abbreviation) ?? "UNK",
    team,
    season,
    jersey: numeric(a.jersey),
    height: text(a.displayHeight),
    weight: numeric(a.weight),
    college: text(obj(a.college).name),
    headshot: image(obj(a.headshot).href),
    status: text(obj(a.status).name),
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
  };
}
export function parseRoster(
  input: unknown,
  season: number,
  teamId: string,
): NflPlayer[] {
  const body = record(input);
  // Empty historical roster responses are NOT evidence of a zero-player team.
  return list(body.athletes).flatMap((group) =>
    list(record(group).items).map((a) => parsePlayer(a, season, teamId)),
  );
}
export interface ValidationRecord {
  code: string;
  severity: "info" | "warning" | "error";
  entityId: string;
  detail: string;
}
export interface ParsedGame extends GameProfile {
  completed: boolean;
  validations: ValidationRecord[];
}
/** Stats are keyed by source keys, never positional assumptions about labels. */
export function keyedMetrics(
  category: string,
  keys: unknown[],
  labels: unknown[],
  values: unknown[],
): FootballMetric[] {
  if (
    keys.length !== values.length ||
    new Set(keys).size !== keys.length ||
    keys.some((k) => typeof k !== "string")
  )
    throw new NflError("SOURCE_STAT_COLUMNS");
  const result = keys.map((key, i) => ({
    category,
    key: String(key),
    label:
      (labels.length === keys.length ? text(labels[i]) : null) ?? String(key),
    value: numeric(values[i]),
    displayValue:
      text(values[i]) ??
      (typeof values[i] === "number" ? String(values[i]) : null),
  }));
  // Preserve composite originals AND their additive components.
  for (const metric of result.slice()) {
    const pairs: Record<string, [string, string]> = {
      "completions/passingAttempts": ["completions", "passingAttempts"],
      "fieldGoalsMade/fieldGoalAttempts": [
        "fieldGoalsMade",
        "fieldGoalAttempts",
      ],
      "extraPointsMade/extraPointAttempts": [
        "extraPointsMade",
        "extraPointAttempts",
      ],
      "sacks-sackYardsLost": ["sacksTaken", "sackYardsLost"],
    };
    const match = metric.displayValue?.match(/^(\d+)[/-](\d+)$/);
    const pair = pairs[metric.key];
    if (pair && match) {
      for (let i = 0; i < 2; i++)
        result.push({
          category,
          key: pair[i],
          label: pair[i],
          value: Number(match[i + 1]),
          displayValue: match[i + 1],
        });
    }
  }
  return result;
}
export function categorizedMetrics(input: unknown): FootballMetric[] {
  const body = record(input);
  return list(obj(body.splits).categories).flatMap((c) => {
    const category = record(c);
    return list(category.stats).map((s) => {
      const stat = record(s);
      return {
        category: text(category.name) ?? "unknown",
        key: text(stat.name) ?? "unknown",
        label: text(stat.displayName) ?? text(stat.name) ?? "Unknown",
        value: numeric(stat.value),
        displayValue: text(stat.displayValue),
      };
    });
  });
}
export function parseSummary(
  input: unknown,
  season: number,
  seasonType: number,
  eventId: string,
): ParsedGame {
  const body = record(input),
    header = record(body.header);
  if (espnId(header.id) !== eventId) throw new NflError("SOURCE_GAME_ID");
  if (
    obj(header.season).year !== undefined &&
    obj(header.season).year !== season
  )
    throw new NflError("SOURCE_GAME_SEASON");
  if (
    obj(header.season).type !== undefined &&
    obj(header.season).type !== seasonType
  )
    throw new NflError("SOURCE_GAME_SEASON_TYPE");
  const competition = record(list(header.competitions)[0]);
  const competitors = list(competition.competitors).map(record);
  const home = competitors.find((c) => c.homeAway === "home"),
    away = competitors.find((c) => c.homeAway === "away");
  if (competitors.length !== 2 || !home || !away)
    throw new NflError("SOURCE_COMPETITORS");
  const teams = competitors.map((c) => parseTeam(c.team));
  if (teams[0].id === teams[1].id) throw new NflError("SOURCE_COMPETITORS");
  const completed = obj(obj(competition.status).type).completed === true;
  const date = text(competition.date);
  if (!date || !Number.isFinite(Date.parse(date)))
    throw new NflError("SOURCE_DATE");
  const score = (c: Record<string, unknown>) =>
    numeric(typeof c.score === "object" ? obj(c.score).value : c.score);
  const game: NflGame = {
    id: eventId,
    season,
    week: numeric(header.week) ?? numeric(obj(header.week).number) ?? 0,
    seasonType: seasonType === 2 ? "REG" : seasonType === 3 ? "POST" : "PRE",
    date,
    homeTeam: espnId(obj(home.team).id),
    awayTeam: espnId(obj(away.team).id),
    homeScore:
      completed || obj(obj(competition.status).type).state === "in"
        ? score(home)
        : null,
    awayScore:
      completed || obj(obj(competition.status).type).state === "in"
        ? score(away)
        : null,
    completed,
    status: text(obj(obj(competition.status).type).description),
  };
  const validations: ValidationRecord[] = [];
  if (completed && (game.homeScore === null || game.awayScore === null))
    throw new NflError("SOURCE_FINAL_SCORE");
  const box = obj(body.boxscore);
  const playerMap = new Map<string, GameProfile["playerStats"][number]>();
  for (const teamBlock of list(box.players).map(record)) {
    const teamId = espnId(obj(teamBlock.team).id);
    if (!teams.some((t) => t.id === teamId))
      throw new NflError("SOURCE_TEAM_MISMATCH");
    for (const category of list(teamBlock.statistics).map(record)) {
      for (const entry of list(category.athletes).map(record)) {
        const player = parsePlayer(entry.athlete, season, teamId);
        const key = `${teamId}:${player.id}`;
        const row = playerMap.get(key) ?? { player, metrics: [] };
        const parsed = keyedMetrics(
          text(category.name) ?? "unknown",
          list(category.keys),
          list(category.labels),
          list(entry.stats),
        );
        if (
          parsed.some((metric) =>
            row.metrics.some(
              (previous) =>
                previous.category === metric.category &&
                previous.key === metric.key,
            ),
          )
        )
          throw new NflError("SOURCE_DUPLICATE_PLAYER_STAT");
        row.metrics.push(...parsed);
        playerMap.set(key, row);
      }
    }
  }
  const teamStats = list(box.teams)
    .map(record)
    .map((t) => {
      const teamId = espnId(obj(t.team).id);
      if (!teams.some((team) => team.id === teamId))
        throw new NflError("SOURCE_TEAM_MISMATCH");
      const metrics = new Map<string, FootballMetric>();
      for (const stat of list(t.statistics).map(record)) {
        const key = text(stat.name);
        if (!key) throw new NflError("SOURCE_STAT_COLUMNS");
        const metric = {
          category: "team",
          key,
          label: text(stat.label) ?? key,
          value: numeric(stat.value) ?? numeric(stat.displayValue),
          displayValue: text(stat.displayValue),
        };
        const previous = metrics.get(key);
        if (previous && previous.value !== metric.value)
          validations.push({
            code: "DUPLICATE_STAT_DISAGREEMENT",
            severity: "warning",
            entityId: teamId,
            detail: key,
          });
        if (!previous) metrics.set(key, metric);
      }
      return { teamId, metrics: [...metrics.values()] };
    });
  const playMap = new Map<string, GameProfile["plays"][number]>();
  const drives = obj(body.drives);
  const allDrives = [
    ...list(drives.previous),
    ...(drives.current ? [drives.current] : []),
  ];
  for (const drive of allDrives)
    for (const p of list(record(drive).plays).map(record)) {
      const id = text(p.id);
      if (!id) throw new NflError("SOURCE_PLAY_ID");
      const play = {
        id,
        text: text(p.text) ?? "",
        period: numeric(obj(p.period).number),
        clock: text(obj(p.clock).displayValue),
        scoringPlay: p.scoringPlay === true,
      };
      const previous = playMap.get(id);
      if (previous && JSON.stringify(previous) !== JSON.stringify(play))
        validations.push({
          code: "PLAY_DISAGREEMENT",
          severity: "warning",
          entityId: id,
          detail: "Repeated play differs within ESPN response",
        });
      playMap.set(id, play);
    }
  if (
    completed &&
    game.homeScore === 0 &&
    game.awayScore === 0 &&
    !playerMap.size
  ) {
    validations.push({
      code: "FINAL_SCORE_UNVERIFIED",
      severity: "warning",
      entityId: eventId,
      detail:
        "Final zero-zero header without athlete stats; raw values retained, curated scores unknown",
    });
    game.homeScore = null;
    game.awayScore = null;
  }
  if (!playerMap.size)
    validations.push({
      code: "BOXSCORE_UNAVAILABLE",
      severity: "info",
      entityId: eventId,
      detail: "No athlete boxscore in this response",
    });
  if (!playMap.size)
    validations.push({
      code: "PLAYS_UNAVAILABLE",
      severity: "info",
      entityId: eventId,
      detail: "No drives/plays in this response",
    });
  validations.push(
    ...reconcilePlayerTotals([...playerMap.values()], teamStats),
  );
  return {
    game,
    teams,
    completed,
    playerStats: [...playerMap.values()],
    teamStats,
    plays: [...playMap.values()],
    sources: [],
    validations,
  };
}
/** Same-provider consistency only, not independent corroboration. */
export function reconcilePlayerTotals(
  players: GameProfile["playerStats"],
  teams: GameProfile["teamStats"],
): ValidationRecord[] {
  const findings: ValidationRecord[] = [];
  for (const team of teams) {
    const expected = team.metrics.find((m) => m.key === "rushingYards")?.value;
    const observed = players
      .filter((p) => p.player.team === team.teamId)
      .flatMap((p) => p.metrics)
      .filter(
        (m) =>
          m.category === "rushing" &&
          m.key === "rushingYards" &&
          m.value !== null,
      );
    if (
      expected !== undefined &&
      expected !== null &&
      observed.length &&
      observed.reduce((n, m) => n + m.value!, 0) !== expected
    )
      findings.push({
        code: "RUSHING_TOTAL_DISAGREEMENT",
        severity: "warning",
        entityId: team.teamId,
        detail:
          "ESPN athlete rushing sum differs from ESPN team total (same provider)",
      });
  }
  return findings;
}
export function passerRating(
  completions: number,
  attempts: number,
  yards: number,
  touchdowns: number,
  interceptions: number,
): number | null {
  if (
    ![completions, attempts, yards, touchdowns, interceptions].every(
      Number.isFinite,
    ) ||
    attempts <= 0 ||
    completions < 0 ||
    completions > attempts ||
    touchdowns < 0 ||
    interceptions < 0
  )
    return null;
  const cap = (n: number) => Math.min(2.375, Math.max(0, n));
  return (
    ((cap((completions / attempts - 0.3) * 5) +
      cap((yards / attempts - 3) * 0.25) +
      cap((touchdowns / attempts) * 20) +
      cap(2.375 - (interceptions / attempts) * 25)) /
      6) *
    100
  );
}
