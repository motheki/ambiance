import type { FootballMetric, NflPlayer } from "@/lib/nfl-types";
import { formatStat, type StatKind } from "@/lib/format";
import { positionGroup, type PositionGroup } from "@/lib/football/position-metrics";

/**
 * The statistic vocabulary of every NFL table: one abbreviation, one full
 * name and one precision per statistic, so "Y/A" reads the same on a player
 * page, a team page and a box score.
 */
export type Lookup = (key: string) => number | null;
export type StatColumn = {
  id: string;
  /** Column header; expanded by `label` in an <abbr title>. */
  abbr: string;
  label: string;
  /** Label in key-stat strips, where the category is not in a header. */
  short: string;
  kind: StatKind;
  value: (get: Lookup) => number | null;
};
export type CategoryId =
  | "passing"
  | "rushing"
  | "receiving"
  | "defense"
  | "kicking"
  | "punting"
  | "returns"
  | "fumbles"
  | "snaps";
export type StatCategory = {
  id: CategoryId;
  label: string;
  columns: StatColumn[];
};

const first =
  (...keys: string[]) =>
  (get: Lookup) => {
    for (const key of keys) {
      const value = get(key);
      if (value !== null) return value;
    }
    return null;
  };
const ratio =
  (
    numerator: (get: Lookup) => number | null,
    denominator: (get: Lookup) => number | null,
    scale = 1,
  ) =>
  (get: Lookup) => {
    const top = numerator(get);
    const bottom = denominator(get);
    return top === null || bottom === null || bottom <= 0 ? null : (top / bottom) * scale;
  };
const col = (
  id: string,
  abbr: string,
  label: string,
  short: string,
  value: (get: Lookup) => number | null,
  kind: StatKind = "count",
): StatColumn => ({ id, abbr, label, short, value, kind });

const completions = first("completions");
const attempts = first("passingAttempts");
const passYards = first("passingYards");
const passTds = first("passingTouchdowns", "passingTds");
const interceptions = first("interceptions");

/** NFL passer rating from its published components; null without attempts. */
export function passerRating(
  cmp: number | null,
  att: number | null,
  yds: number | null,
  td: number | null,
  int: number | null,
): number | null {
  if (cmp === null || att === null || yds === null || td === null || int === null || att <= 0)
    return null;
  const clamp = (value: number) => Math.max(0, Math.min(2.375, value));
  const a = clamp((cmp / att - 0.3) * 5);
  const b = clamp((yds / att - 3) * 0.25);
  const c = clamp((td / att) * 20);
  const d = clamp(2.375 - (int / att) * 25);
  return ((a + b + c + d) / 6) * 100;
}
const rating = (get: Lookup) =>
  get("passerRating") ??
  passerRating(completions(get), attempts(get), passYards(get), passTds(get), interceptions(get));

const rushAtt = first("rushingAttempts");
const rushYards = first("rushingYards");
const receptions = first("receptions");
const recYards = first("receivingYards");
const punts = first("punts");
const puntYards = first("puntYards");

export const STAT_CATEGORIES: Record<CategoryId, StatCategory> = {
  passing: {
    id: "passing",
    label: "Passing",
    columns: [
      col("cmp", "CMP", "Completions", "Cmp", completions),
      col("att", "ATT", "Passing attempts", "Att", attempts),
      col(
        "pct",
        "CMP%",
        "Completion percentage",
        "Cmp %",
        ratio(completions, attempts, 100),
        "percent",
      ),
      col("yds", "YDS", "Passing yards", "Pass yds", passYards),
      col("avg", "Y/A", "Yards per pass attempt", "Yds/att", ratio(passYards, attempts), "average"),
      col("td", "TD", "Passing touchdowns", "Pass TD", passTds),
      col("int", "INT", "Interceptions thrown", "INT", interceptions),
      col("sk", "SK", "Sacks taken", "Sacked", first("sacksTaken")),
      col("rtg", "RTG", "Passer rating", "Rating", rating, "rating"),
    ],
  },
  rushing: {
    id: "rushing",
    label: "Rushing",
    columns: [
      col("att", "ATT", "Rushing attempts", "Carries", rushAtt),
      col("yds", "YDS", "Rushing yards", "Rush yds", rushYards),
      col("avg", "Y/A", "Yards per carry", "Yds/car", ratio(rushYards, rushAtt), "average"),
      col("td", "TD", "Rushing touchdowns", "Rush TD", first("rushingTouchdowns", "rushingTds")),
    ],
  },
  receiving: {
    id: "receiving",
    label: "Receiving",
    columns: [
      col("tgt", "TGT", "Targets", "Targets", first("receivingTargets", "targets")),
      col("rec", "REC", "Receptions", "Rec", receptions),
      col("yds", "YDS", "Receiving yards", "Rec yds", recYards),
      col("avg", "Y/R", "Yards per reception", "Yds/rec", ratio(recYards, receptions), "average"),
      col(
        "td",
        "TD",
        "Receiving touchdowns",
        "Rec TD",
        first("receivingTouchdowns", "receivingTds"),
      ),
    ],
  },
  defense: {
    id: "defense",
    label: "Defense",
    columns: [
      col("solo", "SOLO", "Solo tackles", "Tackles", first("soloTackles")),
      col("tfl", "TFL", "Tackles for loss", "TFL", first("tacklesForLoss")),
      col("sk", "SK", "Sacks", "Sacks", first("sacks")),
      col("qbh", "QBH", "Quarterback hits", "QB hits", first("QBHits")),
      col("int", "INT", "Interceptions", "INT", first("defensiveInterceptions")),
      col("pd", "PD", "Passes defended", "PD", first("passesDefended")),
      col("td", "TD", "Defensive touchdowns", "Def TD", first("defensiveTouchdowns")),
    ],
  },
  kicking: {
    id: "kicking",
    label: "Kicking",
    columns: [
      col("fgm", "FGM", "Field goals made", "FG made", first("fieldGoalsMade")),
      col("fga", "FGA", "Field goal attempts", "FG att", first("fieldGoalAttempts")),
      col(
        "fgp",
        "FG%",
        "Field goal percentage",
        "FG %",
        ratio(first("fieldGoalsMade"), first("fieldGoalAttempts"), 100),
        "percent",
      ),
      col("xpm", "XPM", "Extra points made", "XP made", first("extraPointsMade")),
      col("xpa", "XPA", "Extra point attempts", "XP att", first("extraPointAttempts")),
    ],
  },
  punting: {
    id: "punting",
    label: "Punting",
    columns: [
      col("punts", "PUNTS", "Punts", "Punts", punts),
      col("yds", "YDS", "Punt yards", "Punt yds", puntYards),
      col("avg", "AVG", "Yards per punt", "Yds/punt", ratio(puntYards, punts), "average"),
      col("in20", "IN20", "Punts inside the 20", "Inside 20", first("puntsInside20")),
    ],
  },
  returns: {
    id: "returns",
    label: "Returns",
    columns: [
      col("kr", "KR", "Kick returns", "Kick ret", first("kickReturns")),
      col("kryds", "KR YDS", "Kick return yards", "KR yds", first("kickReturnYards")),
      col("pr", "PR", "Punt returns", "Punt ret", first("puntReturns")),
      col("pryds", "PR YDS", "Punt return yards", "PR yds", first("puntReturnYards")),
    ],
  },
  fumbles: {
    id: "fumbles",
    label: "Fumbles",
    columns: [
      col("fum", "FUM", "Fumbles", "Fumbles", first("fumbles")),
      col("lost", "LOST", "Fumbles lost", "Lost", first("fumblesLost")),
    ],
  },
  snaps: {
    id: "snaps",
    label: "Snaps",
    columns: [
      col("off", "OFF", "Offensive snaps", "Off snaps", first("offenseSnaps")),
      col("def", "DEF", "Defensive snaps", "Def snaps", first("defenseSnaps")),
      col("st", "ST", "Special teams snaps", "ST snaps", first("specialTeamsSnaps")),
    ],
  },
};

const CATEGORY_ORDER: CategoryId[] = [
  "passing",
  "rushing",
  "receiving",
  "defense",
  "kicking",
  "punting",
  "returns",
  "fumbles",
  "snaps",
];
const ROLE_CATEGORIES: Record<PositionGroup, CategoryId[]> = {
  QB: ["passing", "rushing", "fumbles"],
  RB: ["rushing", "receiving", "returns", "fumbles"],
  WR: ["receiving", "rushing", "returns", "fumbles"],
  TE: ["receiving", "fumbles"],
  K: ["kicking"],
  P: ["punting"],
  DEF: ["defense", "returns"],
  OL: ["snaps"],
  LS: ["snaps"],
};

type Ref = readonly [CategoryId, string];
/** The handful of numbers that say what a player at this position did. */
const KEY_STATS: Record<PositionGroup, Ref[]> = {
  QB: [
    ["passing", "yds"],
    ["passing", "td"],
    ["passing", "int"],
    ["passing", "pct"],
    ["passing", "rtg"],
    ["rushing", "yds"],
  ],
  RB: [
    ["rushing", "yds"],
    ["rushing", "avg"],
    ["rushing", "td"],
    ["receiving", "rec"],
    ["receiving", "yds"],
    ["receiving", "td"],
  ],
  WR: [
    ["receiving", "rec"],
    ["receiving", "yds"],
    ["receiving", "avg"],
    ["receiving", "td"],
    ["receiving", "tgt"],
  ],
  TE: [
    ["receiving", "rec"],
    ["receiving", "yds"],
    ["receiving", "avg"],
    ["receiving", "td"],
    ["receiving", "tgt"],
  ],
  DEF: [
    ["defense", "solo"],
    ["defense", "tfl"],
    ["defense", "sk"],
    ["defense", "qbh"],
    ["defense", "int"],
    ["defense", "pd"],
  ],
  K: [
    ["kicking", "fgm"],
    ["kicking", "fga"],
    ["kicking", "fgp"],
    ["kicking", "xpm"],
    ["kicking", "xpa"],
  ],
  P: [
    ["punting", "punts"],
    ["punting", "yds"],
    ["punting", "avg"],
    ["punting", "in20"],
  ],
  OL: [
    ["snaps", "off"],
    ["snaps", "st"],
  ],
  LS: [["snaps", "st"]],
};
/** Wider per-game and per-season lines for logs and history tables. */
const LINE_STATS: Record<PositionGroup, Ref[]> = {
  QB: [
    ...["cmp", "att", "pct", "yds", "avg", "td", "int", "sk", "rtg"].map(
      (id) => ["passing", id] as const,
    ),
    ...["att", "yds", "td"].map((id) => ["rushing", id] as const),
  ],
  RB: [
    ...["att", "yds", "avg", "td"].map((id) => ["rushing", id] as const),
    ...["tgt", "rec", "yds", "td"].map((id) => ["receiving", id] as const),
    ["fumbles", "fum"],
  ],
  WR: [
    ...["tgt", "rec", "yds", "avg", "td"].map((id) => ["receiving", id] as const),
    ...["att", "yds", "td"].map((id) => ["rushing", id] as const),
  ],
  TE: [...["tgt", "rec", "yds", "avg", "td"].map((id) => ["receiving", id] as const)],
  DEF: ["solo", "tfl", "sk", "qbh", "int", "pd", "td"].map((id) => ["defense", id] as const),
  K: ["fgm", "fga", "fgp", "xpm", "xpa"].map((id) => ["kicking", id] as const),
  P: ["punts", "yds", "avg", "in20"].map((id) => ["punting", id] as const),
  OL: ["off", "def", "st"].map((id) => ["snaps", id] as const),
  LS: ["off", "def", "st"].map((id) => ["snaps", id] as const),
};

export type StatRef = { category: StatCategory; column: StatColumn };
const resolve = (refs: Ref[]): StatRef[] =>
  refs.map(([category, id]) => ({
    category: STAT_CATEGORIES[category],
    column: STAT_CATEGORIES[category].columns.find((column) => column.id === id)!,
  }));

export function keyStats(position?: string | null): StatRef[] {
  const group = positionGroup(position);
  return group ? resolve(KEY_STATS[group]) : [];
}
export function lineStats(position?: string | null): StatRef[] {
  const group = positionGroup(position);
  return group ? resolve(LINE_STATS[group]) : [];
}

/**
 * Regular-season totals keyed by statistic. Provider enrichments, per-season
 * projections and draft facts are separate measurements and never stand in
 * for a total.
 */
export function metricLookup(metrics: readonly FootballMetric[] = []): Lookup {
  const values = new Map<string, number | null>();
  for (const metric of metrics) {
    if (/^(?:ngs|pfr)_|^season:|^draft$|^combine$/.test(metric.category)) continue;
    const value =
      typeof metric.value === "number" && Number.isFinite(metric.value) ? metric.value : null;
    if (!values.has(metric.key) || (values.get(metric.key) === null && value !== null))
      values.set(metric.key, value);
  }
  return (key) => values.get(key) ?? null;
}

const PLAYER_FIELDS = {
  passingYards: "passingYards",
  passingTds: "passingTds",
  interceptions: "interceptions",
  rushingYards: "rushingYards",
  rushingTds: "rushingTds",
  receivingYards: "receivingYards",
  receivingTds: "receivingTds",
  receptions: "receptions",
  targets: "targets",
} as const satisfies Record<string, keyof NflPlayer>;

/** A season projection's own fields back up its summary metrics. */
export function playerLookup(player: NflPlayer): Lookup {
  const metrics = metricLookup(player.summaryMetrics ?? []);
  return (key) => {
    const value = metrics(key);
    if (value !== null) return value;
    const field = PLAYER_FIELDS[key as keyof typeof PLAYER_FIELDS];
    const fallback = field ? player[field] : null;
    return typeof fallback === "number" && Number.isFinite(fallback) ? fallback : null;
  };
}

/** Categories with at least one recorded value, the position's own first. */
export function categoriesFor(
  position: string | null | undefined,
  lookups: Lookup[],
): StatCategory[] {
  const group = positionGroup(position);
  const own = group ? ROLE_CATEGORIES[group] : [];
  const recorded = (category: StatCategory, nonzero: boolean) =>
    category.columns.some((column) =>
      lookups.some((get) => {
        const value = column.value(get);
        return value !== null && (!nonzero || value !== 0);
      }),
    );
  return [
    ...own.map((id) => STAT_CATEGORIES[id]).filter((category) => recorded(category, false)),
    // Off-role production (a receiver's carry, a lineman's return) is shown only when nonzero.
    ...CATEGORY_ORDER.filter((id) => !own.includes(id) && id !== "snaps")
      .map((id) => STAT_CATEGORIES[id])
      .filter((category) => recorded(category, true)),
  ];
}

/** Drops columns with no recorded value in any row. */
export function recordedColumns<T extends { column: StatColumn }>(
  refs: T[],
  lookups: Lookup[],
): T[] {
  return refs.filter(({ column }) => lookups.some((get) => column.value(get) !== null));
}

export function formatColumn(column: StatColumn, get: Lookup): string {
  return formatStat(column.value(get), column.kind);
}
