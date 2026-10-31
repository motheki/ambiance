import type { FootballMetric, NflPlayer } from "../nfl-types";

/** Presentation only: underlying game and season facts retain every observation. */
export const POSITION_GROUPS = {
  QB: {
    positions: ["QB"],
    categories: ["passing", "derived", "rushing", "fumbles"],
  },
  RB: {
    positions: ["RB", "FB", "HB", "TB"],
    categories: ["rushing", "receiving", "fumbles", "returns"],
  },
  WR: {
    positions: ["WR"],
    categories: ["receiving", "rushing", "returns", "fumbles"],
  },
  TE: { positions: ["TE"], categories: ["receiving", "fumbles"] },
  K: { positions: ["K", "PK"], categories: ["kicking"] },
  P: { positions: ["P"], categories: ["punting"] },
  DEF: {
    positions: [
      "CB",
      "DB",
      "S",
      "SAF",
      "FS",
      "SS",
      "LB",
      "ILB",
      "OLB",
      "MLB",
      "DE",
      "DT",
      "DL",
      "NT",
      "EDGE",
    ],
    categories: ["defensive", "defense", "returns"],
  },
  OL: {
    positions: ["OL", "OT", "T", "LT", "RT", "OG", "G", "LG", "RG", "C"],
    categories: ["blocking", "offensiveLine"],
  },
  LS: { positions: ["LS"], categories: ["specialTeams"] },
} as const;

export type PositionGroup = keyof typeof POSITION_GROUPS;
export function positionGroup(
  position?: string | null,
): PositionGroup | undefined {
  const normalized = position?.trim().toUpperCase();
  return (Object.keys(POSITION_GROUPS) as PositionGroup[]).find((group) =>
    (POSITION_GROUPS[group].positions as readonly string[]).includes(
      normalized ?? "",
    ),
  );
}

export const FOOTBALL_UNITS = [
  "Offense",
  "Defense",
  "Special teams",
  "Other positions",
] as const;
export type FootballUnit = (typeof FOOTBALL_UNITS)[number];

/** Group by a player's roster position; unknown positions remain visible. */
export function footballUnit(position?: string | null): FootballUnit {
  const group = positionGroup(position);
  if (group === "DEF") return "Defense";
  if (group === "K" || group === "P" || group === "LS") return "Special teams";
  return group ? "Offense" : "Other positions";
}

const fieldCategory: Record<string, string> = {
  passingYards: "passing",
  passingTds: "passing",
  passingTouchdowns: "passing",
  passingAttempts: "passing",
  completions: "passing",
  interceptions: "passing",
  sacksTaken: "passing",
  sackYardsLost: "passing",
  passerRating: "derived",
  rushingYards: "rushing",
  rushingTds: "rushing",
  rushingTouchdowns: "rushing",
  rushingAttempts: "rushing",
  receivingYards: "receiving",
  receivingTds: "receiving",
  receivingTouchdowns: "receiving",
  receptions: "receiving",
  targets: "receiving",
  receivingTargets: "receiving",
  soloTackles: "defensive",
  tacklesForLoss: "defensive",
  sacks: "defensive",
  QBHits: "defensive",
  defensiveInterceptions: "defensive",
  interceptionYards: "defensive",
  passesDefended: "defensive",
  defensiveTouchdowns: "defensive",
  fieldGoalsMade: "kicking",
  fieldGoalAttempts: "kicking",
  extraPointsMade: "kicking",
  extraPointAttempts: "kicking",
  punts: "punting",
  puntYards: "punting",
  puntsInside20: "punting",
  kickReturns: "returns",
  kickReturnYards: "returns",
  puntReturns: "returns",
  puntReturnYards: "returns",
  fumbles: "fumbles",
  fumblesLost: "fumbles",
};

export function relevantMetrics(
  metrics: FootballMetric[],
  position?: string | null,
): FootballMetric[] {
  const group = positionGroup(position);
  const categories: readonly string[] | undefined = group
    ? POSITION_GROUPS[group].categories
    : undefined;
  const category = (metric: FootballMetric) => {
    const sourceCategory = metric.category
      .replace(/^season:/, "")
      .replace(/^(?:ngs|pfr)_/, "");
    return ["regular", "career", "boxscore", ""].includes(sourceCategory)
      ? (fieldCategory[metric.key] ?? sourceCategory)
      : sourceCategory;
  };
  return metrics
    .filter((metric) => {
      if (["draft", "combine"].includes(metric.category)) return false;
      if (metric.key === "games") return true;
      if (!categories) return true;
      const kind = category(metric);
      if (kind === "snaps") {
        if (metric.key === "snapGames") return true;
        if (metric.key === "specialTeamsSnaps")
          return metric.value !== null && metric.value !== 0;
        if (group === "DEF") return metric.key === "defenseSnaps";
        return (
          !["K", "P", "LS"].includes(group ?? "") &&
          metric.key === "offenseSnaps"
        );
      }
      if (!categories.includes(kind)) return false;
      // Secondary rushing/return rows with no production obscure a receiver's role.
      if (
        (group === "WR" || group === "DEF") &&
        ["rushing", "returns"].includes(kind)
      )
        return metric.value !== null && metric.value !== 0;
      return true;
    })
    .sort((a, b) => {
      if (!categories) return 0;
      const rank = (metric: FootballMetric) =>
        metric.key === "games"
          ? -1
          : category(metric) === "snaps"
            ? categories.length
            : categories.indexOf(category(metric));
      return rank(a) - rank(b);
    });
}

export function contextMetrics(metrics: FootballMetric[]): FootballMetric[] {
  return metrics.filter(
    (metric) => metric.category === "draft" || metric.category === "combine",
  );
}

export const PLAYER_SUMMARY_FIELDS = [
  ["passingYards", "Passing yards"],
  ["passingTds", "Passing touchdowns"],
  ["interceptions", "Interceptions thrown"],
  ["rushingYards", "Rushing yards"],
  ["rushingTds", "Rushing touchdowns"],
  ["receivingYards", "Receiving yards"],
  ["receivingTds", "Receiving touchdowns"],
  ["receptions", "Receptions"],
  ["targets", "Targets"],
  ["games", "Games"],
] as const satisfies readonly (readonly [keyof NflPlayer, string])[];

export function metricLabel(metric: FootballMetric): string {
  // Provider attribution belongs on Data sources; labels describe the statistic.
  if (metric.label && metric.label !== metric.key)
    return metric.label.replace(/^(?:NGS|PFR|NFLverse)\s*[·:–-]\s*/i, "");
  return metric.key
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^./, (value) => value.toUpperCase());
}

export function metricCategoryLabel(category: string): string {
  if (/^(?:ngs|pfr)_/.test(category)) return "regular season";
  return category.replace(/^season:/, "season ").replaceAll("_", " ");
}
