/** Pure PPR valuation and reconciliation. No network, filesystem, or application DB. */
export const SKILL_POSITIONS = ["QB", "RB", "WR", "TE"] as const;
export type SkillPosition = (typeof SKILL_POSITIONS)[number];
export type Position = SkillPosition | "K" | "DST";
export type Row = Record<string, unknown>;
export const isSkillPosition = (value: string): value is SkillPosition =>
  (SKILL_POSITIONS as readonly string[]).includes(value);
const NAME_ALIASES: Record<string, string> = {
  kenwalker: "kennethwalker",
  kennygainwell: "kennethgainwell",
  cameronward: "camward",
  hollywoodbrown: "marquisebrown",
  bamknight: "zonovanknight",
};
const TEAM_ALIASES: Record<string, string> = {
  ARZ: "ARI",
  BLT: "BAL",
  CLV: "CLE",
  HST: "HOU",
  JAX: "JAC",
  LVR: "LV",
};
export function nameKey(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .replace(/(?:iii|ii|jr|sr)$/, "");
  return NAME_ALIASES[key] ?? key;
}
export function teamKey(team: string | null | undefined): string {
  return (team && (TEAM_ALIASES[team] ?? team)) || "FA";
}

export interface LeagueSettings {
  teams: number;
  qb: number;
  rb: number;
  wr: number;
  te: number;
  flex: number;
  bench: number;
  kicker: number;
  dst: number;
  pass_td: number;
}
export class League implements LeagueSettings {
  teams = 12;
  qb = 1;
  rb = 2;
  wr = 2;
  te = 1;
  flex = 1;
  bench = 6;
  kicker = 1;
  dst = 1;
  pass_td = 4;
  constructor(settings: Partial<LeagueSettings> = {}) {
    Object.assign(this, settings);
  }
  validate(): void {
    if (!Number.isInteger(this.teams) || this.teams < 6 || this.teams > 20)
      throw new Error("Team count must be between 6 and 20.");
    if (this.qb !== 1 || this.pass_td !== 4)
      throw new Error(
        "This consensus model supports one QB and four-point passing TDs only.",
      );
    for (const key of [
      "qb",
      "rb",
      "wr",
      "te",
      "flex",
      "bench",
      "kicker",
      "dst",
    ] as const) {
      if (!Number.isInteger(this[key]) || this[key] < 0 || this[key] > 10)
        throw new Error("Roster slot counts must be between 0 and 10.");
    }
    if (Math.min(this.rb, this.wr, this.te) < 1)
      throw new Error("At least one RB, WR, and TE slot is required.");
  }
  toDict(): LeagueSettings & { rounds: number } {
    this.validate();
    return {
      teams: this.teams,
      qb: this.qb,
      rb: this.rb,
      wr: this.wr,
      te: this.te,
      flex: this.flex,
      bench: this.bench,
      kicker: this.kicker,
      dst: this.dst,
      pass_td: this.pass_td,
      rounds:
        this.qb +
        this.rb +
        this.wr +
        this.te +
        this.flex +
        this.bench +
        this.kicker +
        this.dst,
    };
  }
}
// Python's round uses ties-to-even. Comparing the binary fraction also preserves
// cases such as round(2.675, 2) == 2.67 rather than JS's scaled Math.round result.
export function rounded(value: number): number;
export function rounded(value: null): null;
export function rounded(value: number | null): number | null;
export function rounded(value: number | null): number | null {
  if (value === null) return null;
  if (!Number.isFinite(value)) throw new Error("Non-finite model value.");
  const bytes = new DataView(new ArrayBuffer(8));
  bytes.setFloat64(0, Math.abs(value));
  const bits = bytes.getBigUint64(0);
  // BigInt constructors also compile under Next's default ES2017 target.
  const one = BigInt(1),
    two = BigInt(2),
    fractionBits = BigInt(52);
  const exponent = Number((bits >> fractionBits) & BigInt(2047));
  const fraction =
    (bits & ((one << fractionBits) - one)) +
    (exponent ? one << fractionBits : BigInt(0));
  const shift = (exponent || 1) - 1023 - 52;
  const numerator =
    fraction * BigInt(100) * (shift > 0 ? one << BigInt(shift) : one);
  const denominator = shift < 0 ? one << BigInt(-shift) : one;
  let quotient = numerator / denominator;
  const remainder = numerator % denominator;
  if (
    remainder * two > denominator ||
    (remainder * two === denominator && quotient % two === one)
  )
    quotient++;
  return ((value < 0 ? -1 : 1) * Number(quotient)) / 100;
}
export interface HistorySeason {
  games: number;
  points: number;
  ppg: number;
  targets: number;
  receptions: number;
  carries: number;
  rec_yards: number;
  rush_yards: number;
  target_share: number | null;
  late_ppg_change: number | null;
  team: string;
}
export type History = Record<string, HistorySeason>;
export interface InjurySeason {
  season: number;
  injuries: string[];
  out_weeks: number;
  report_weeks: number;
}
export interface Opportunity {
  games: number;
  expected_ppg: number;
}
export interface Coaches {
  head_coach?: string;
  coordinator?: string;
  playcaller?: string;
}
export interface EditorialNote {
  status?: string;
  injury?: string;
  min_round?: number;
  projection_invalid?: boolean;
  note?: string;
  date?: string;
  url?: string;
}
export interface DraftContext {
  season: number;
  reviewed_at: string | null;
  players: Record<string, EditorialNote>;
  teams: Record<string, EditorialNote>;
}
export interface Projection {
  name: string;
  team: string;
  pos: SkillPosition;
  points: number;
  games: number;
  targets: number;
  receptions: number;
  rec_yards: number;
  rec_td: number;
  carries: number;
  rush_yards: number;
  rush_td: number;
  pass_yards: number;
  pass_td: number;
  interceptions: number;
}
export interface RankingPlayer {
  player_id: string | number;
  player_name: string;
  player_position_id: string;
  player_team_id?: string;
  player_bye_week?: string | number | null;
  rank_ecr: number | string;
  rank_std?: number | string | null;
  tier?: number | null;
  player_filename?: string;
  player_page_url?: string;
}
export interface Rankings {
  year: number | string;
  scoring: string;
  week: number | string;
  last_updated: string;
  players: RankingPlayer[];
}
export interface News {
  url: string;
  retrieved_at: string;
  status: string;
  headline?: string;
  article_url?: string;
  reported_age?: string;
  error?: string;
}
export interface RankablePlayer {
  id: string;
  name: string;
  pos: Position;
  plan_points: number | null;
  ecr: number;
  history_signal: number;
  market_rank: number | null;
  context: EditorialNote;
  vor?: number | null;
  score?: number;
  rank?: number;
  market_edge?: number | null;
}
export interface Player extends RankablePlayer {
  gsis_id: string | null;
  team: string;
  bye: number | null;
  age: number | null;
  rookie: boolean;
  ecr_tier: number | null;
  rank_sd: number;
  adp: number | null;
  projection: Projection | null;
  fp_points: number | null;
  history: History;
  weighted_ppg: number | null;
  injury_history: InjurySeason[];
  opportunity: Opportunity | null;
  status: string;
  injury: string | null;
  injury_note: string | null;
  status_updated: number | null;
  roster_status: string | null;
  depth: number | null;
  coaches: Coaches;
  coach_changed: boolean;
  team_changed: boolean;
  warnings: string[];
  news_url: string | null;
  news?: News | null;
}
export interface Baseline {
  points: number;
  player: string;
  position_rank: number;
}
export type Baselines = Record<SkillPosition, Baseline>;
const numeric = (value: unknown): number => Number(value ?? 0);
const nullableNumber = (value: unknown): number | null =>
  value == null || value === "" ? null : Number(value);
const nullableString = (value: unknown): string | null =>
  value == null || value === "" ? null : String(value);
function groups(rows: Row[], field: string): Map<string, Row[]> {
  const result = new Map<string, Row[]>();
  for (const row of rows) {
    const key = String(row[field]);
    const list = result.get(key) ?? [];
    list.push(row);
    result.set(key, list);
  }
  return result;
}
const sum = (rows: Row[], field: string): number =>
  rows.reduce((total, row) => total + numeric(row[field]), 0);
function mean(rows: Row[], field: string): number | null {
  const values = rows.filter((row) => row[field] != null);
  return values.length ? sum(values, field) / values.length : null;
}
export function historicalStats(frames: Row[][]): Record<string, History> {
  const history: Record<string, History> = {};
  for (const frame of frames) {
    for (const [id, rows] of groups(
      frame.filter(
        (row) =>
          row.season_type === "REG" && isSkillPosition(String(row.position)),
      ),
      "player_id",
    )) {
      const games = new Set(rows.map((row) => row.game_id)).size;
      const early = rows.filter((row) => numeric(row.week) < 10),
        late = rows.filter((row) => numeric(row.week) >= 10);
      const points = sum(rows, "fantasy_points_ppr");
      const trend =
        Math.min(early.length, late.length) >= 4
          ? numeric(mean(late, "fantasy_points_ppr")) -
            numeric(mean(early, "fantasy_points_ppr"))
          : null;
      (history[id] ??= {})[String(rows[0].season)] = {
        games,
        points: rounded(points),
        ppg: rounded(points / games),
        targets: sum(rows, "targets"),
        receptions: sum(rows, "receptions"),
        carries: sum(rows, "carries"),
        rec_yards: sum(rows, "receiving_yards"),
        rush_yards: sum(rows, "rushing_yards"),
        target_share: rounded(mean(rows, "target_share")),
        late_ppg_change: rounded(trend),
        team: teamKey(
          nullableString(
            [...rows].sort((a, b) => numeric(a.week) - numeric(b.week)).at(-1)
              ?.team,
          ),
        ),
      };
    }
  }
  return history;
}
export function injuryHistory(frames: Row[][]): Record<string, InjurySeason[]> {
  const output: Record<string, InjurySeason[]> = {};
  for (const frame of frames) {
    for (const [id, rows] of groups(
      frame.filter((row) => row.game_type === "REG"),
      "gsis_id",
    )) {
      const reports = rows
        .map((row) => ({
          row,
          values: [
            "report_primary_injury",
            "report_secondary_injury",
            "practice_primary_injury",
            "practice_secondary_injury",
          ].flatMap((key) => {
            if (!row[key]) return [];
            const value = String(row[key]),
              normalized = value.toLowerCase().replace(/-/g, " ");
            return normalized.includes("not injury") ||
              normalized.includes("resting") ||
              ["rest", "personal"].includes(normalized.trim())
              ? []
              : [value];
          }),
        }))
        .filter((report) => report.values.length);
      const injuries = [
        ...new Set(reports.flatMap((report) => report.values)),
      ].sort();
      if (injuries.length)
        (output[id] ??= []).push({
          season: numeric(rows[0].season),
          injuries,
          out_weeks: new Set(
            reports
              .filter((report) => report.row.report_status === "Out")
              .map((report) => report.row.week),
          ).size,
          report_weeks: new Set(reports.map((report) => report.row.week)).size,
        });
    }
  }
  return output;
}
export function opportunityStats(frame: Row[]): Record<string, Opportunity> {
  const output: Record<string, Opportunity> = {};
  for (const [id, rows] of groups(
    frame.filter((row) => numeric(row.week) <= 18),
    "player_id",
  )) {
    const s = (field: string) => sum(rows, field);
    const expected =
      s("pass_yards_gained_exp") * 0.04 +
      s("pass_touchdown_exp") * 4 +
      s("pass_interception_exp") * -2 +
      (s("rec_yards_gained_exp") + s("rush_yards_gained_exp")) * 0.1 +
      (s("rec_touchdown_exp") + s("rush_touchdown_exp")) * 6 +
      s("receptions_exp") +
      (s("rec_fumble_lost") + s("rush_fumble_lost")) * -2 +
      (s("pass_two_point_conv_exp") +
        s("rec_two_point_conv_exp") +
        s("rush_two_point_conv_exp")) *
        2;
    const games = new Set(rows.map((row) => row.game_id)).size;
    output[id] = { games, expected_ppg: rounded(expected / games) };
  }
  return output;
}
// Compensated summation matches Python 3.12+'s float sum, avoiding a .9999999999999999
// weight denominator. Column aggregates may still differ from Polars SIMD at half cents.
function preciseSum(values: number[]): number {
  let total = 0,
    correction = 0;
  for (const value of values) {
    const next = total + value;
    correction +=
      Math.abs(total) >= Math.abs(value)
        ? total - next + value
        : value - next + total;
    total = next;
  }
  return total + correction;
}
export function historySignal(
  history: History,
  season: number,
  opportunity: Opportunity | null,
  changed: boolean,
): [number | null, number] {
  const samples = [0.6, 0.3, 0.1].flatMap((weight, index) =>
    history[String(season - index - 1)]
      ? [{ value: history[String(season - index - 1)].ppg, weight }]
      : [],
  );
  if (!samples.length) return [null, 0];
  const weighted =
    preciseSum(samples.map((sample) => sample.value * sample.weight)) /
    preciseSum(samples.map((sample) => sample.weight));
  const latest = history[String(season - 1)];
  if (!latest || latest.games < 4) return [rounded(weighted), 0];
  let signal = (latest.ppg - weighted) * 0.5;
  if (latest.late_ppg_change !== null) signal += latest.late_ppg_change * 0.15;
  if (opportunity && opportunity.games >= 4)
    signal += (opportunity.expected_ppg - latest.ppg) * 0.15;
  return [
    rounded(weighted),
    rounded(Math.max(-3, Math.min(3, signal)) * (changed ? 0.5 : 1)),
  ];
}
export interface AssemblyData {
  season: number;
  ids: Row[];
  sleepers: Record<string, Row>;
  rankings: Rankings;
  market: Record<string, number>;
  adp: Record<string, number>;
  history: Record<string, History>;
  injuries: Record<string, InjurySeason[]>;
  opportunity: Record<string, Opportunity>;
  projections: Record<string, Projection>;
  coaches: Record<string, Coaches>;
  prior_coaches: Record<string, Coaches>;
  context: DraftContext;
  fp_points: Record<string, number>;
}
export function assemblePlayers(data: AssemblyData): Player[] {
  const ids = Object.fromEntries(
    data.ids
      .filter((player) => player.fantasypros_id)
      .map((player) => [String(player.fantasypros_id), player]),
  );
  const byName = new Map<string, Row[]>();
  for (const player of Object.values(data.sleepers))
    if (player.full_name) {
      const key = nameKey(String(player.full_name));
      byName.set(key, [...(byName.get(key) ?? []), player]);
    }
  const rows: Player[] = [];
  for (const player of data.rankings.players) {
    const position = player.player_position_id;
    if (!isSkillPosition(position) && position !== "K" && position !== "DST")
      continue;
    const pid = String(player.player_id),
      identity = ids[pid] ?? {},
      key = nameKey(player.player_name);
    let sleeper = data.sleepers[String(identity.sleeper_id)] ?? {};
    const matches = (byName.get(key) ?? []).filter(
      (p) => p.position === position,
    );
    if (!Object.keys(sleeper).length && matches.length === 1)
      sleeper = matches[0];
    const gsis = nullableString(identity.gsis_id || sleeper.gsis_id),
      team = teamKey(nullableString(sleeper.team || player.player_team_id));
    const history = (gsis && data.history[gsis]) || {},
      injuries = (gsis && data.injuries[gsis]) || [],
      opportunity = (gsis && data.opportunity[gsis]) || null;
    let projection: Projection | null = data.projections[key] ?? null;
    const context = data.context.players[key] ?? {},
      coaches = data.coaches[team] ?? {},
      priorCoaches = data.prior_coaches[team] ?? {};
    const coachChanged = (
      ["head_coach", "coordinator", "playcaller"] as const
    ).some((k) => coaches[k] !== priorCoaches[k]);
    const prior = history[String(data.season - 1)],
      teamChanged = !!prior && team !== prior.team;
    const [weighted, signal] = historySignal(
      history,
      data.season,
      opportunity,
      coachChanged || teamChanged,
    );
    const warnings: string[] = [];
    if (team !== teamKey(player.player_team_id))
      warnings.push("Roster sources disagree on team; verify before picking.");
    if (projection && projection.team !== team) {
      warnings.push(
        "Projection predates a team change; excluded from valuation.",
      );
      projection = null;
    }
    if (context.projection_invalid) {
      warnings.push(
        "ESPN quarterback workload conflicts with current starter news; valuation uses consensus only.",
      );
      projection = null;
    }
    let planPoints: number | null = null;
    if (projection && isSkillPosition(position)) {
      const games = Math.max(1, projection.games);
      planPoints =
        (projection.points *
          Math.min(games, { QB: 15, RB: 14, WR: 15, TE: 15 }[position])) /
        games;
    }
    let status =
      nullableString(sleeper.injury_status) || "No designation reported";
    if (!Object.keys(sleeper).length && isSkillPosition(position))
      status = "Injury feed unmatched";
    rows.push({
      id: pid,
      gsis_id: gsis,
      name: player.player_name,
      pos: position,
      team,
      bye: Number(player.player_bye_week || 0) || null,
      age: nullableNumber(sleeper.age || identity.age),
      rookie:
        sleeper.years_exp === 0 || Number(identity.draft_year) === data.season,
      ecr: Number(player.rank_ecr),
      ecr_tier: player.tier ?? null,
      rank_sd: Number(player.rank_std || 0),
      market_rank: data.market[pid] ?? null,
      adp: data.adp[pid] ?? null,
      projection,
      plan_points: rounded(planPoints),
      fp_points: data.fp_points[key] ?? null,
      history,
      weighted_ppg: weighted,
      history_signal: signal,
      injury_history: injuries,
      opportunity,
      status: context.status || status,
      injury: nullableString(sleeper.injury_body_part),
      injury_note: nullableString(sleeper.injury_notes),
      status_updated: nullableNumber(sleeper.news_updated),
      roster_status: nullableString(sleeper.status),
      depth: nullableNumber(sleeper.depth_chart_order),
      coaches,
      coach_changed: coachChanged,
      team_changed: teamChanged,
      context,
      warnings,
      news_url: player.player_page_url ?? null,
    });
  }
  return rows;
}
export type Ranked<T> = T & {
  vor: number | null;
  score: number;
  rank: number;
  market_edge: number | null;
};
export function rankPlayers<T extends RankablePlayer>(
  players: T[],
  league: League,
): [Ranked<T>[], Baselines] {
  league.validate();
  const starters = {
    QB: league.qb,
    RB: league.rb,
    WR: league.wr,
    TE: league.te,
  };
  const ranked = Object.fromEntries(
    SKILL_POSITIONS.map((pos) => [
      pos,
      players
        .filter((p) => p.pos === pos && p.plan_points !== null)
        .sort((a, b) => b.plan_points! - a.plan_points!),
    ]),
  ) as Record<SkillPosition, T[]>;
  const flexPool = (["RB", "WR", "TE"] as const)
    .flatMap((pos) => ranked[pos].slice(starters[pos] * league.teams))
    .sort((a, b) => b.plan_points! - a.plan_points!);
  const demands = {
    QB: league.qb * league.teams,
    RB: league.rb * league.teams,
    WR: league.wr * league.teams,
    TE: league.te * league.teams,
  };
  for (const player of flexPool.slice(0, league.flex * league.teams))
    if (isSkillPosition(player.pos)) demands[player.pos]++;
  const baselines = {} as Baselines;
  for (const pos of SKILL_POSITIONS) {
    if (ranked[pos].length <= demands[pos])
      throw new Error(`Insufficient ${pos} projections for this league.`);
    const replacement = ranked[pos][demands[pos]];
    baselines[pos] = {
      points: replacement.plan_points!,
      player: replacement.name,
      position_rank: demands[pos] + 1,
    };
  }
  const values: T[] = [];
  for (const player of players) {
    player.vor = null;
    if (player.plan_points !== null && isSkillPosition(player.pos)) {
      player.vor = rounded(player.plan_points - baselines[player.pos].points);
      values.push(player);
    }
  }
  const valueRanks = new Map(
    values
      .sort((a, b) => b.vor! - a.vor! || a.ecr - b.ecr)
      .map((p, i) => [p.id, i + 1]),
  );
  for (const player of players) {
    player.score = rounded(
      0.7 * player.ecr +
        0.3 * (valueRanks.get(player.id) ?? player.ecr) -
        player.history_signal,
    );
    if (player.pos === "K" || player.pos === "DST")
      player.score = 1000 + player.ecr;
    const floor = player.context.min_round ?? 0;
    if (floor)
      player.score = Math.max(player.score, (floor - 1) * league.teams + 1);
  }
  players.sort(
    (a, b) =>
      a.score! - b.score! ||
      a.ecr - b.ecr ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  players.forEach((player, index) => {
    player.rank = index + 1;
    player.market_edge =
      player.market_rank === null
        ? null
        : rounded(player.market_rank - player.rank);
  });
  return [players as Ranked<T>[], baselines];
}
