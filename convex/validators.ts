import { v } from "convex/values";

const nullableNumber = v.union(v.number(), v.null());
const nullableString = v.union(v.string(), v.null());
export const position = v.union(
  v.literal("QB"),
  v.literal("RB"),
  v.literal("WR"),
  v.literal("TE"),
  v.literal("K"),
  v.literal("DST"),
);
const skillPosition = v.union(
  v.literal("QB"),
  v.literal("RB"),
  v.literal("WR"),
  v.literal("TE"),
);
export const league = v.object({
  teams: v.number(),
  qb: v.number(),
  rb: v.number(),
  wr: v.number(),
  te: v.number(),
  flex: v.number(),
  bench: v.number(),
  kicker: v.number(),
  dst: v.number(),
  pass_td: v.number(),
  rounds: v.number(),
});
const coaches = v.object({
  head_coach: v.optional(v.string()),
  coordinator: v.optional(v.string()),
  playcaller: v.optional(v.string()),
});
const editorialNote = v.object({
  status: v.optional(v.string()),
  injury: v.optional(v.string()),
  min_round: v.optional(v.number()),
  projection_invalid: v.optional(v.boolean()),
  note: v.optional(v.string()),
  date: v.optional(v.string()),
  url: v.optional(v.string()),
});
const projection = v.object({
  name: v.string(),
  team: v.string(),
  pos: skillPosition,
  points: v.number(),
  games: v.number(),
  targets: v.number(),
  receptions: v.number(),
  rec_yards: v.number(),
  rec_td: v.number(),
  carries: v.number(),
  rush_yards: v.number(),
  rush_td: v.number(),
  pass_yards: v.number(),
  pass_td: v.number(),
  interceptions: v.number(),
});
const historySeason = v.object({
  games: v.number(),
  points: v.number(),
  ppg: v.number(),
  targets: v.number(),
  receptions: v.number(),
  carries: v.number(),
  rec_yards: v.number(),
  rush_yards: v.number(),
  target_share: nullableNumber,
  late_ppg_change: nullableNumber,
  team: v.string(),
});
const news = v.object({
  url: v.string(),
  retrieved_at: v.string(),
  status: v.string(),
  headline: v.optional(v.string()),
  article_url: v.optional(v.string()),
  reported_age: v.optional(v.string()),
  error: v.optional(v.string()),
});
export const player = v.object({
  id: v.string(),
  gsis_id: nullableString,
  name: v.string(),
  pos: position,
  team: v.string(),
  bye: nullableNumber,
  age: nullableNumber,
  rookie: v.boolean(),
  ecr: v.number(),
  ecr_tier: nullableNumber,
  rank_sd: v.number(),
  market_rank: nullableNumber,
  adp: nullableNumber,
  projection: v.union(projection, v.null()),
  plan_points: nullableNumber,
  fp_points: nullableNumber,
  history: v.record(v.string(), historySeason),
  weighted_ppg: nullableNumber,
  history_signal: v.number(),
  injury_history: v.array(
    v.object({
      season: v.number(),
      injuries: v.array(v.string()),
      out_weeks: v.number(),
      report_weeks: v.number(),
    }),
  ),
  opportunity: v.union(
    v.object({ games: v.number(), expected_ppg: v.number() }),
    v.null(),
  ),
  status: v.string(),
  injury: nullableString,
  injury_note: nullableString,
  status_updated: nullableNumber,
  roster_status: nullableString,
  depth: nullableNumber,
  coaches,
  coach_changed: v.boolean(),
  team_changed: v.boolean(),
  context: editorialNote,
  warnings: v.array(v.string()),
  news_url: nullableString,
  news: v.optional(v.union(news, v.null())),
  vor: nullableNumber,
  score: v.number(),
  rank: v.number(),
  market_edge: nullableNumber,
});
const baseline = v.object({
  points: v.number(),
  player: v.string(),
  position_rank: v.number(),
});
const source = v.object({
  url: v.string(),
  retrieved_at: v.string(),
  file: v.string(),
  status: v.union(v.literal("ok"), v.literal("unavailable")),
  error: v.optional(v.string()),
  rows: v.optional(v.number()),
  seasons: v.optional(v.array(v.union(v.string(), v.number()))),
  published_at: v.optional(v.string()),
  usable_rows: v.optional(v.number()),
});
export const metadataFields = {
  season: v.number(),
  built_at: v.string(),
  ranking_date: v.string(),
  projection_date: v.string(),
  editorial_date: nullableString,
  offline: v.boolean(),
  model: v.string(),
  league,
  teams: v.record(v.string(), coaches),
  prior_teams: v.record(v.string(), coaches),
  team_notes: v.record(v.string(), editorialNote),
  baselines: v.object({
    QB: baseline,
    RB: baseline,
    WR: baseline,
    TE: baseline,
  }),
  sources: v.record(v.string(), source),
  warnings: v.array(v.string()),
  coverage: v.object({
    players: v.number(),
    teams: v.number(),
    projections: v.number(),
    history: v.number(),
    injury_history: v.number(),
    headlines: v.number(),
    adp: v.number(),
    market_order: v.number(),
  }),
};
export const metadata = v.object(metadataFields);
export const board = v.object({
  ...metadataFields,
  players: v.array(player),
  snapshotId: v.optional(v.string()),
});
export const draftState = v.object({
  version: v.literal(1),
  season: v.number(),
  league,
  seat: nullableNumber,
  picks: v.array(
    v.object({
      id: v.string(),
      owner: v.union(v.literal("mine"), v.literal("taken")),
    }),
  ),
  boardId: v.optional(v.string()),
});
