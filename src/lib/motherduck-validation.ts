import type { Board } from "./board-types";
import { League } from "./model";
import { MotherDuckError } from "./motherduck";

export const MAX_BOARD_BYTES = 4 * 1024 * 1024;
const MAX_METADATA_BYTES = 256 * 1024;
const MAX_PLAYER_BYTES = 32 * 1024;
const MAX_PLAYERS = 2000;
type Check = (value: unknown) => boolean;
const string: Check = (v) => typeof v === "string";
const number: Check = (v) => typeof v === "number" && Number.isFinite(v);
const boolean: Check = (v) => typeof v === "boolean";
const nullable =
  (check: Check): Check =>
  (v) =>
    v === null || check(v);
const optional =
  (check: Check): Check =>
  (v) =>
    v === undefined || check(v);
const array =
  (check: Check): Check =>
  (v) =>
    Array.isArray(v) && v.every(check);
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const record =
  (check: Check): Check =>
  (v) =>
    object(v) && Object.values(v).every(check);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    object(v) &&
    Object.keys(v).every((key) => Object.hasOwn(fields, key)) &&
    Object.entries(fields).every(([key, check]) => check(v[key]));
const fields = (names: string, check: Check): Record<string, Check> =>
  Object.fromEntries(names.split(" ").map((name) => [name, check]));
const oneOf =
  (...values: unknown[]): Check =>
  (v) =>
    values.includes(v);
const coaches = shape(
  fields("head_coach coordinator playcaller", optional(string)),
);
const note = shape({
  ...fields("status injury note date url", optional(string)),
  min_round: optional(number),
  projection_invalid: optional(boolean),
});
const league = shape(
  fields("teams qb rb wr te flex bench kicker dst pass_td rounds", number),
);
const player = shape({
  ...fields("id name team status", string),
  pos: oneOf("QB", "RB", "WR", "TE", "K", "DST"),
  ...fields(
    "gsis_id injury injury_note roster_status news_url",
    nullable(string),
  ),
  ...fields(
    "bye age ecr_tier market_rank adp plan_points fp_points weighted_ppg status_updated depth vor market_edge",
    nullable(number),
  ),
  ...fields("rookie coach_changed team_changed", boolean),
  ...fields("ecr rank_sd history_signal score rank", number),
  projection: nullable(
    shape({
      ...fields("name team", string),
      pos: oneOf("QB", "RB", "WR", "TE"),
      ...fields(
        "points games targets receptions rec_yards rec_td carries rush_yards rush_td pass_yards pass_td interceptions",
        number,
      ),
    }),
  ),
  history: record(
    shape({
      ...fields(
        "games points ppg targets receptions carries rec_yards rush_yards",
        number,
      ),
      ...fields("target_share late_ppg_change", nullable(number)),
      team: string,
    }),
  ),
  injury_history: array(
    shape({
      ...fields("season out_weeks report_weeks", number),
      injuries: array(string),
    }),
  ),
  opportunity: nullable(shape(fields("games expected_ppg", number))),
  coaches,
  context: note,
  warnings: array(string),
  news: optional(
    nullable(
      shape({
        ...fields("url retrieved_at status", string),
        ...fields("headline article_url reported_age error", optional(string)),
      }),
    ),
  ),
});
const baseline = shape({
  points: number,
  player: string,
  position_rank: number,
});
const metadata = shape({
  season: number,
  ...fields("built_at ranking_date projection_date model", string),
  editorial_date: nullable(string),
  offline: boolean,
  league,
  teams: record(coaches),
  prior_teams: record(coaches),
  team_notes: record(note),
  baselines: shape(fields("QB RB WR TE", baseline)),
  sources: record(
    shape({
      ...fields("url retrieved_at file", string),
      status: oneOf("ok", "unavailable"),
      ...fields("error published_at", optional(string)),
      ...fields("rows usable_rows", optional(number)),
      seasons: optional(array((v) => string(v) || number(v))),
    }),
  ),
  warnings: array(string),
  coverage: shape(
    fields(
      "players teams projections history injury_history headlines adp market_order",
      number,
    ),
  ),
});
const bytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v));
function reject(message: string): never {
  throw new MotherDuckError("INVALID_IMPORT", message);
}

/** Full runtime shape validation independent of Convex and network access. */
export function validateBoardImport(value: unknown): Board {
  if (!object(value)) reject("Board must be a JSON object.");
  const { players, snapshotId: _snapshotId, ...meta } = value;
  void _snapshotId; // Imports always get a new immutable snapshot, including exported artifacts.
  if (!metadata(meta))
    reject("Board metadata has an invalid shape or non-finite numbers.");
  if (
    !Array.isArray(players) ||
    players.length < 1 ||
    players.length > MAX_PLAYERS
  )
    reject("Invalid player count.");
  if (!players.every(player))
    reject("Player data has an invalid shape or non-finite numbers.");
  const board = { ...meta, players } as unknown as Board;
  if (
    !Number.isInteger(board.season) ||
    board.season < 1900 ||
    board.season > 9999
  )
    reject("Invalid season.");
  try {
    const settings = new League(board.league);
    settings.validate();
    if (settings.toDict().rounds !== board.league.rounds)
      reject("Round count does not match roster slots.");
  } catch {
    reject("Invalid league settings or round count.");
  }
  if (board.coverage.players !== players.length)
    reject("Coverage player count does not match the import.");
  if (
    Object.values(board.coverage).some((v) => !Number.isSafeInteger(v) || v < 0)
  )
    reject("Invalid coverage count.");
  if (bytes(meta) > MAX_METADATA_BYTES) reject("Board metadata is too large.");
  const seen = new Set<string>();
  for (const p of board.players) {
    if (!p.id || p.id.length > 128 || seen.has(p.id))
      reject("Player IDs must be nonempty and unique.");
    seen.add(p.id);
    if (!Number.isInteger(p.rank) || p.rank < 1)
      reject("Player rank must be a positive integer.");
    if (bytes(p) > MAX_PLAYER_BYTES) reject("Player document is too large.");
  }
  if (bytes(board) > MAX_BOARD_BYTES)
    reject("Board exceeds the bounded read budget.");
  return board;
}
