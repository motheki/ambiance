import type {
  NflDataset,
  NflGame,
  NflPlayer,
  NflSource,
  NflTeam,
} from "./nfl-types";
import {
  MAX_NFL_BYTES,
  MAX_NFL_PLAYERS,
  NflError,
  type NflRow,
  validateNflSeason,
} from "./nflread";

function invalid(): never {
  throw new NflError("INVALID_IMPORT");
}
function text(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" && typeof value !== "number") return invalid();
  const result = String(value).trim();
  return result && !["NA", "null", "NaN"].includes(result) ? result : null;
}
function num(value: unknown): number | null {
  const str = text(value);
  if (str === null) return null;
  const n = Number(str);
  if (!Number.isFinite(n)) return invalid();
  return n;
}
function required(value: unknown): string {
  return text(value) ?? invalid();
}
function image(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password
      ? raw
      : null;
  } catch {
    return null;
  }
}
export function nflTeamId(value: unknown): string | null {
  const id = text(value);
  return id === "LAR" ? "LA" : id === "JAC" ? "JAX" : id === "WSH" ? "WAS" : id;
}
function height(value: unknown): string | null {
  const inches = num(value);
  return inches === null ? null : `${Math.floor(inches / 12)}'${inches % 12}\"`;
}
function rosterId(row: NflRow): string {
  return (
    text(row.gsis_id) ??
    (text(row.smart_id)
      ? `smart:${row.smart_id}`
      : text(row.esb_id)
        ? `esb:${row.esb_id}`
        : invalid())
  );
}
function unique(rows: NflRow[], key: string): Map<string, NflRow> {
  const map = new Map<string, NflRow>();
  for (const row of rows) {
    const id = required(row[key]);
    if (map.has(id)) invalid();
    map.set(id, row);
  }
  return map;
}

/** See NflPlayer.rating for the exact midrank formula and denominator. */
export function rateNflPlayers(players: NflPlayer[]): NflPlayer[] {
  const ratings = new Map<string, number>();
  for (const position of ["QB", "RB", "WR", "TE"]) {
    const group = players
      .filter(
        (p) =>
          p.position === position &&
          p.games !== null &&
          p.games >= 3 &&
          p.fantasyPoints !== null &&
          Number.isFinite(p.fantasyPoints),
      )
      .sort(
        (a, b) =>
          a.fantasyPoints! - b.fantasyPoints! || a.id.localeCompare(b.id),
      );
    if (group.length < 2) continue;
    for (let first = 0; first < group.length;) {
      let end = first + 1;
      while (
        end < group.length &&
        group[end].fantasyPoints === group[first].fantasyPoints
      )
        end++;
      const midrank = (first + 1 + end) / 2;
      const rating =
        Math.round((1000 * (midrank - 1)) / (group.length - 1)) / 10;
      for (let i = first; i < end; i++) ratings.set(group[i].id, rating);
      first = end;
    }
  }
  return players.map((p) => ({ ...p, rating: ratings.get(p.id) ?? null }));
}

export interface NflRawSeason {
  season: number;
  players: NflRow[];
  rosters: NflRow[];
  playerStats: NflRow[];
  teams: NflRow[];
  schedules: NflRow[];
  sources: NflSource[];
  updatedAt: string;
}

/** Projection, not object spreading: upstream additions cannot leak to the API.
 * Roster identity is GSIS, then upstream smart/esb ID; missing identities fail.
 * Traded players are one row: latest roster week, then ACT, then team as a
 * deterministic tie-break. Stats are upstream REG season totals (already span
 * teams), never summed again. Player directory only fills static biography;
 * latest_team/status are intentionally NOT used for historical seasons.
 */
export function transformNflSeason(raw: NflRawSeason): NflDataset {
  const season = validateNflSeason(raw.season);
  const directory = unique(
    raw.players.filter((p) => text(p.gsis_id)),
    "gsis_id",
  );
  if (
    raw.rosters.some((r) => num(r.season) !== season) ||
    raw.playerStats.some(
      (r) => num(r.season) !== season || r.season_type !== "REG",
    )
  )
    invalid();
  // Upstream includes one null-ID team/unattributed bucket (games=272 in
  // 2025). Preserve it in raw/source row counts, never invent a player for it.
  const stats = unique(
    raw.playerStats.filter((s) => text(s.player_id)),
    "player_id",
  );
  const rosters = new Map<string, NflRow>();
  const sorted = [...raw.rosters].sort(
    (a, b) =>
      (num(b.week) ?? -1) - (num(a.week) ?? -1) ||
      Number(b.status === "ACT") - Number(a.status === "ACT") ||
      required(a.team).localeCompare(required(b.team)),
  );
  for (const r of sorted) {
    const id = rosterId(r);
    if (!rosters.has(id)) rosters.set(id, r);
  }
  const ids = [...new Set([...rosters.keys(), ...stats.keys()])].sort();
  if (!ids.length || ids.length > MAX_NFL_PLAYERS) invalid(); // never silently truncate
  const players = rateNflPlayers(
    ids.map((id): NflPlayer => {
      const r = rosters.get(id) ?? {},
        s = stats.get(id) ?? {},
        p = directory.get(id) ?? {};
      return {
        id,
        name: required(r.full_name ?? s.player_display_name ?? p.display_name),
        position: required(r.position ?? s.position ?? p.position),
        team: nflTeamId(r.team ?? s.recent_team),
        jersey: num(r.jersey_number),
        height: height(r.height ?? p.height),
        weight: num(r.weight ?? p.weight),
        college: text(r.college ?? p.college_name),
        headshot: image(r.headshot_url ?? s.headshot_url ?? p.headshot),
        status: text(r.status),
        season,
        games: num(s.games),
        passingYards: num(s.passing_yards),
        passingTds: num(s.passing_tds),
        interceptions: num(s.passing_interceptions),
        rushingYards: num(s.rushing_yards),
        rushingTds: num(s.rushing_tds),
        receivingYards: num(s.receiving_yards),
        receivingTds: num(s.receiving_tds),
        receptions: num(s.receptions),
        targets: num(s.targets),
        fantasyPoints: num(s.fantasy_points),
        rating: null,
      };
    }),
  );
  const games: NflGame[] = raw.schedules
    .filter((g) => num(g.season) === season)
    .map((g) => ({
      id: required(g.game_id),
      season,
      week: num(g.week) ?? invalid(),
      seasonType: required(g.game_type),
      date: required(g.gameday),
      awayTeam: nflTeamId(g.away_team) ?? invalid(),
      homeTeam: nflTeamId(g.home_team) ?? invalid(),
      awayScore: num(g.away_score),
      homeScore: num(g.home_score),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const usedTeams = new Set(
    [
      ...players.map((p) => p.team),
      ...games.flatMap((g) => [g.homeTeam, g.awayTeam]),
    ].filter(Boolean),
  );
  // The live teams asset includes both LA and its LAR alias. Prefer the
  // canonical row before joining, avoiding a duplicate Rams team/player join.
  const teamRows = new Map<string, NflRow>();
  for (const t of [...raw.teams].sort((a, b) =>
    required(a.team_abbr).localeCompare(required(b.team_abbr)),
  )) {
    const id = nflTeamId(t.team_abbr)!;
    if (!teamRows.has(id) || t.team_abbr === id) teamRows.set(id, t);
  }
  const teams: NflTeam[] = [...teamRows.values()]
    .filter((t) => usedTeams.has(nflTeamId(t.team_abbr)))
    .map((t) => ({
      id: nflTeamId(t.team_abbr)!,
      name: required(t.team_name),
      conference: text(t.team_conf),
      division: text(t.team_division),
      logo: image(t.team_logo_espn ?? t.team_logo_wikipedia),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const dataset: NflDataset = {
    schemaVersion: 1,
    season,
    seasons: [season],
    updatedAt: raw.updatedAt,
    sources: raw.sources.map((s) => ({
      name: s.name,
      url: s.url,
      retrievedAt: s.retrievedAt,
      rows: s.rows,
      license: s.license,
    })),
    players,
    teams,
    games,
  };
  return validateNflDataset(dataset);
}

const playerKeys =
  "id name position team jersey height weight college headshot status season games passingYards passingTds interceptions rushingYards rushingTds receivingYards receivingTds receptions targets fantasyPoints rating".split(
    " ",
  );
function keys(
  value: unknown,
  expected: string[],
): asserts value is Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== expected.length ||
    expected.some((k) => !Object.hasOwn(value, k))
  )
    invalid();
}
function stringField(value: unknown, nullable = false) {
  if (nullable && value === null) return;
  if (typeof value !== "string" || !value || value.length > 2048) invalid();
}
function numberField(value: unknown, nullable = false) {
  if (nullable && value === null) return;
  if (typeof value !== "number" || !Number.isFinite(value)) invalid();
}
function uniqueIds(rows: { id: string }[]) {
  if (new Set(rows.map((r) => r.id)).size !== rows.length) invalid();
}
/** Also validates stored JSON before it crosses the public boundary. Extra keys
 * are rejected, not forwarded. Payload corruption is a sanitized backend error. */
export function validateNflDataset(value: unknown): NflDataset {
  keys(value, [
    "schemaVersion",
    "season",
    "seasons",
    "updatedAt",
    "sources",
    "players",
    "teams",
    "games",
  ]);
  if (value.schemaVersion !== 1) invalid();
  validateNflSeason(value.season);
  if (
    !Array.isArray(value.seasons) ||
    !value.seasons.length ||
    value.seasons.length > 2 ||
    new Set(value.seasons).size !== value.seasons.length
  )
    invalid();
  value.seasons.forEach(validateNflSeason);
  stringField(value.updatedAt);
  if (!Number.isFinite(Date.parse(value.updatedAt as string))) invalid();
  if (
    !Array.isArray(value.players) ||
    !value.players.length ||
    value.players.length > MAX_NFL_PLAYERS ||
    !Array.isArray(value.teams) ||
    !value.teams.length ||
    value.teams.length > 40 ||
    !Array.isArray(value.games) ||
    value.games.length > 400 ||
    !Array.isArray(value.sources) ||
    !value.sources.length ||
    value.sources.length > 5
  )
    invalid();
  for (const p of value.players) {
    keys(p, playerKeys);
    for (const k of ["id", "name", "position"]) stringField(p[k]);
    for (const k of ["team", "height", "college", "headshot", "status"])
      stringField(p[k], true);
    for (const k of playerKeys.filter(
      (k) =>
        ![
          "id",
          "name",
          "position",
          "team",
          "height",
          "college",
          "headshot",
          "status",
        ].includes(k),
    ))
      numberField(p[k], k !== "season");
    if (
      p.season !== value.season ||
      (p.rating !== null && (Number(p.rating) < 0 || Number(p.rating) > 100))
    )
      invalid();
    if (p.headshot !== null && image(p.headshot) !== p.headshot) invalid();
  }
  for (const t of value.teams) {
    keys(t, ["id", "name", "conference", "division", "logo"]);
    stringField(t.id);
    stringField(t.name);
    for (const k of ["conference", "division", "logo"]) stringField(t[k], true);
    if (t.logo !== null && image(t.logo) !== t.logo) invalid();
  }
  const teamIds = new Set(value.teams.map((t) => t.id));
  if (value.players.some((p) => p.team !== null && !teamIds.has(p.team)))
    invalid();
  for (const g of value.games) {
    keys(g, [
      "id",
      "season",
      "week",
      "seasonType",
      "date",
      "awayTeam",
      "homeTeam",
      "awayScore",
      "homeScore",
    ]);
    for (const k of ["id", "seasonType", "date", "awayTeam", "homeTeam"])
      stringField(g[k]);
    numberField(g.week);
    numberField(g.awayScore, true);
    numberField(g.homeScore, true);
    if (
      g.season !== value.season ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(g.date)) ||
      !teamIds.has(g.awayTeam) ||
      !teamIds.has(g.homeTeam)
    )
      invalid();
  }
  for (const s of value.sources) {
    keys(s, ["name", "url", "retrievedAt", "rows", "license"]);
    for (const k of ["name", "url", "retrievedAt", "license"])
      stringField(s[k]);
    numberField(s.rows);
    if (
      !Number.isInteger(s.rows) ||
      Number(s.rows) < 0 ||
      !Number.isFinite(Date.parse(String(s.retrievedAt))) ||
      !String(s.url).startsWith(
        "https://github.com/nflverse/nflverse-data/releases/download/",
      )
    )
      invalid();
  }
  uniqueIds(value.players);
  uniqueIds(value.teams);
  uniqueIds(value.games);
  if (
    new TextEncoder().encode(JSON.stringify(value)).byteLength > MAX_NFL_BYTES
  )
    invalid();
  return value as unknown as NflDataset;
}
