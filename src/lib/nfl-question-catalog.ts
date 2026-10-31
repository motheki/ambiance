/** Shared vocabulary only. Query expressions remain server-owned. */
export interface QuestionMetric {
  key: string;
  label: string;
  aliases: string[];
  category: string;
  source: "core" | "enrichment" | "derived";
  observedKey: string;
  denominator?: string;
  multiplier?: number;
  minimumSamples?: number;
}
const core = (
  key: string,
  label: string,
  category: string,
  aliases: string[] = [],
  observedKey = key,
): QuestionMetric => ({
  key,
  label,
  category,
  aliases: [label.toLowerCase(), ...aliases],
  source: "core",
  observedKey,
});
const extra = (
  key: string,
  label: string,
  category: string,
  aliases: string[] = [],
): QuestionMetric => ({
  key,
  label,
  category,
  aliases: [label.toLowerCase(), ...aliases],
  source: "enrichment",
  observedKey: key,
});
const rate = (
  key: string,
  label: string,
  category: string,
  observedKey: string,
  denominator: string,
  aliases: string[],
  multiplier = 1,
): QuestionMetric => ({
  key,
  label,
  category,
  aliases: [label.toLowerCase(), ...aliases],
  source: "derived",
  observedKey,
  denominator,
  multiplier,
  minimumSamples:
    category === "passing"
      ? 100
      : category === "rushing"
        ? 50
        : category === "receiving"
          ? 20
          : 10,
});
export const QUESTION_METRICS: QuestionMetric[] = [
  core("passingYards", "Passing yards", "passing", [
    "pass yards",
    "yards passing",
    "yards thrown",
  ]),
  core(
    "passingTds",
    "Passing touchdowns",
    "passing",
    ["pass touchdowns", "touchdown passes"],
    "passingTouchdowns",
  ),
  core("rushingYards", "Rushing yards", "rushing", [
    "rush yards",
    "yards rushing",
    "yards on the ground",
  ]),
  core(
    "rushingTds",
    "Rushing touchdowns",
    "rushing",
    ["rush touchdowns"],
    "rushingTouchdowns",
  ),
  core("receivingYards", "Receiving yards", "receiving", [
    "receiving yardage",
    "yards receiving",
  ]),
  core(
    "receivingTds",
    "Receiving touchdowns",
    "receiving",
    ["touchdown catches"],
    "receivingTouchdowns",
  ),
  core("receptions", "Receptions", "receiving", ["catches"]),
  core(
    "targets",
    "Targets",
    "receiving",
    ["receiving targets"],
    "receivingTargets",
  ),
  core("completions", "Completions", "passing", [
    "completed passes",
    "pass completions",
  ]),
  core("passingAttempts", "Passing attempts", "passing", [
    "pass attempts",
    "passes attempted",
  ]),
  core("rushingAttempts", "Rushing attempts", "rushing", [
    "carries",
    "rush attempts",
  ]),
  core("interceptions", "Interceptions thrown", "passing", [
    "passing interceptions",
    "picks thrown",
  ]),
  core("defensiveInterceptions", "Defensive interceptions", "defensive", [
    "interceptions",
    "picks",
    "interceptions caught",
  ]),
  core("sacks", "Sacks", "defensive"),
  core("soloTackles", "Solo tackles", "defensive", ["tackles"]),
  core("tacklesForLoss", "Tackles for loss", "defensive", ["tfl"]),
  core("QBHits", "Quarterback hits", "defensive", ["qb hits"]),
  core("passesDefended", "Passes defended", "defensive", ["pass breakups"]),
  core("sacksTaken", "Sacks taken", "passing", ["times sacked"]),
  core("fieldGoalsMade", "Field goals made", "kicking", [
    "field goals",
    "fg made",
  ]),
  core("fieldGoalAttempts", "Field goal attempts", "kicking", ["fg attempts"]),
  core("extraPointsMade", "Extra points made", "kicking", ["extra points"]),
  core("punts", "Punts", "punting"),
  core("puntYards", "Punt yards", "punting", ["punting yards"]),
  core("kickReturnYards", "Kick return yards", "returns", [
    "kickoff return yards",
  ]),
  core("puntReturnYards", "Punt return yards", "returns"),
  rate(
    "completionPercentage",
    "Completion percentage",
    "passing",
    "completions",
    "passingAttempts",
    ["completion rate", "completion pct"],
    100,
  ),
  rate(
    "yardsPerPassAttempt",
    "Yards per pass attempt",
    "passing",
    "passingYards",
    "passingAttempts",
    ["passing yards per attempt", "yards per throw"],
  ),
  rate(
    "yardsPerCarry",
    "Yards per carry",
    "rushing",
    "rushingYards",
    "rushingAttempts",
    ["rushing average", "rushing yards per attempt"],
  ),
  rate(
    "yardsPerReception",
    "Yards per reception",
    "receiving",
    "receivingYards",
    "receptions",
    ["yards per catch"],
  ),
  rate(
    "fieldGoalPercentage",
    "Field goal percentage",
    "kicking",
    "fieldGoalsMade",
    "fieldGoalAttempts",
    ["field goal rate", "fg percentage"],
    100,
  ),
  extra("pfr_rushing_yac", "Rushing yards after contact", "pfr_rushing", [
    "yards after contact",
    "rushing yac",
  ]),
  extra(
    "pfr_rushing_yac_att",
    "Yards after contact per attempt",
    "pfr_rushing",
    ["yards after contact per carry"],
  ),
  extra("pfr_rushing_ybc", "Rushing yards before contact", "pfr_rushing", [
    "yards before contact",
  ]),
  extra("pfr_rushing_brk_tkl", "Broken tackles", "pfr_rushing", [
    "tackles broken",
  ]),
  extra("pfr_receiving_yac", "Receiving yards after catch", "pfr_receiving", [
    "yards after catch",
    "receiving yac",
  ]),
  extra("pfr_receiving_adot", "Average depth of target", "pfr_receiving", [
    "adot",
    "depth of target",
  ]),
  extra("pfr_receiving_drop", "Dropped targets", "pfr_receiving", [
    "drops",
    "dropped catches",
  ]),
  extra("pfr_receiving_drop_percent", "Drop percentage", "pfr_receiving", [
    "drop rate",
  ]),
  extra("ngs_receiving_avg_separation", "Separation", "ngs_receiving", [
    "average separation",
    "receiving separation",
  ]),
  extra("ngs_receiving_avg_cushion", "Cushion", "ngs_receiving", [
    "average cushion",
  ]),
  extra(
    "ngs_receiving_avg_yac",
    "Yards after catch per reception",
    "ngs_receiving",
    ["yards after catch per catch"],
  ),
  extra(
    "ngs_receiving_avg_yac_above_expectation",
    "YAC above expectation",
    "ngs_receiving",
    ["yards after catch above expectation"],
  ),
  extra(
    "ngs_rushing_rush_yards_over_expected",
    "Rushing yards above expectation",
    "ngs_rushing",
    ["rushing yards over expected", "ryoe"],
  ),
  extra(
    "ngs_rushing_rush_yards_over_expected_per_att",
    "Rushing yards above expectation per attempt",
    "ngs_rushing",
    ["ryoe per attempt", "rushing yards over expected per carry"],
  ),
  extra("ngs_passing_avg_time_to_throw", "Time to throw", "ngs_passing", [
    "average time to throw",
  ]),
  extra(
    "ngs_passing_completion_percentage_above_expectation",
    "Completion percentage above expectation",
    "ngs_passing",
    ["cpoe", "completion percentage over expected"],
  ),
  extra(
    "ngs_passing_avg_intended_air_yards",
    "Intended air yards per pass",
    "ngs_passing",
    ["average intended air yards"],
  ),
  extra("pfr_passing_pressure_pct", "Pressure percentage", "pfr_passing", [
    "pressure rate",
  ]),
  extra("pfr_passing_on_tgt_pct", "On-target percentage", "pfr_passing", [
    "on target percentage",
    "on target rate",
  ]),
  extra("pfr_defensive_prss", "Pressures", "pfr_defensive", [
    "defensive pressures",
    "quarterback pressures",
  ]),
  extra("pfr_defensive_hrry", "Hurries", "pfr_defensive", [
    "quarterback hurries",
  ]),
  extra("pfr_defensive_m_tkl", "Missed tackles", "pfr_defensive"),
  extra("offenseSnaps", "Offensive snaps", "snaps", ["offense snaps"]),
  extra("defenseSnaps", "Defensive snaps", "snaps", ["defense snaps"]),
  extra("specialTeamsSnaps", "Special teams snaps", "snaps"),
];
export const QUESTION_EXAMPLES = [
  "Who had the most passing yards in 2024?",
  "Derrick Henry yards after contact in 2024",
  "Compare Patrick Mahomes and Josh Allen passing touchdowns in 2024",
  "Top 10 sacks in 2024",
  "Tom Brady career passing yards",
  "Find A.J. Brown",
];
