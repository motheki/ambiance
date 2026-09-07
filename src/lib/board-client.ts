import type { Board, DraftState, SavedDraft } from "./board-types";
import { validate } from "./draft";
import { League } from "./model";

export class BoardClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "BoardClientError";
  }
}

const invalidResponse = (): never => {
  throw new BoardClientError(
    "INVALID_RESPONSE",
    "The API returned invalid data.",
  );
};
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
type Check = (v: unknown) => boolean;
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
const record =
  (check: Check): Check =>
  (v) =>
    object(v) && Object.values(v).every(check);
const shape =
  (fields: Record<string, Check>): Check =>
  (v) =>
    object(v) && Object.entries(fields).every(([key, check]) => check(v[key]));
const fields = (names: string, check: Check) =>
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
const boardShape = shape({
  season: number,
  ...fields("snapshotId built_at ranking_date projection_date model", string),
  editorial_date: nullable(string),
  offline: boolean,
  league,
  players: array(player),
  teams: record(coaches),
  prior_teams: record(coaches),
  team_notes: record(note),
  baselines: shape(
    fields(
      "QB RB WR TE",
      shape({ points: number, player: string, position_rank: number }),
    ),
  ),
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

function validLeague(value: Board["league"]) {
  try {
    const settings = new League(value);
    settings.validate();
    return settings.toDict().rounds === value.rounds;
  } catch {
    return false;
  }
}

export function parseBoard(value: unknown): Board | null {
  if (value === null) return null;
  if (!boardShape(value)) return invalidResponse();
  const board = value as Board;
  if (
    !board.snapshotId ||
    !Number.isSafeInteger(board.season) ||
    !validLeague(board.league) ||
    board.players.length === 0 ||
    board.players.length > 2000 ||
    board.coverage.players !== board.players.length ||
    Object.values(board.coverage).some(
      (v) => !Number.isSafeInteger(v) || v < 0,
    ) ||
    new Set(board.players.map((p) => p.id)).size !== board.players.length ||
    board.players.some(
      (p) => !p.id || !Number.isSafeInteger(p.rank) || p.rank < 1,
    )
  )
    return invalidResponse();
  return board;
}

/** Validate old-snapshot drafts too, so recovery can export their original picks. */
export function parseSavedDraft(value: unknown): SavedDraft | null {
  if (value === null) return null;
  if (
    !object(value) ||
    !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 ||
    !object(value.state) ||
    !league(value.state.league) ||
    !Number.isSafeInteger(value.state.season) ||
    typeof value.state.boardId !== "string" ||
    !value.state.boardId ||
    !array(shape({ id: string, owner: oneOf("mine", "taken") }))(
      value.state.picks,
    )
  )
    return invalidResponse();
  const state = value.state as unknown as DraftState;
  if (!validLeague(state.league)) return invalidResponse();
  try {
    // Membership in the active snapshot is checked separately, before rendering.
    const checked = validate(state, {
      season: state.season,
      league: state.league,
      snapshotId: state.boardId,
      players: state.picks.map(({ id }) => ({ id })) as Board["players"],
    });
    return { state: checked, revision: value.revision as number };
  } catch {
    return invalidResponse();
  }
}

/** Fixed same-origin endpoints only; capabilities never enter URLs or headers. */
async function request(
  path: "/api/board" | "/api/draft",
  method: "GET" | "POST" | "PUT",
  body?: unknown,
  signal?: AbortSignal,
): Promise<unknown> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timer = setTimeout(abort, 15_000);
  try {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      mode: "same-origin",
      credentials: "same-origin",
      redirect: "error",
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const value: unknown = await response.json();
    if (!response.ok) {
      if (
        object(value) &&
        typeof value.code === "string" &&
        typeof value.message === "string"
      )
        throw new BoardClientError(value.code, value.message);
      return invalidResponse();
    }
    return value;
  } catch (error) {
    if (error instanceof BoardClientError) throw error;
    throw new BoardClientError(
      controller.signal.aborted ? "REQUEST_ABORTED" : "NETWORK_ERROR",
      "The request could not be confirmed.",
    );
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

function checkSecret(secret: string) {
  if (!/^[a-f0-9]{64}$/.test(secret))
    throw new BoardClientError("INVALID_SECRET", "Invalid private draft key.");
}
export async function getBoard(signal?: AbortSignal) {
  return parseBoard(await request("/api/board", "GET", undefined, signal));
}
export async function getDraft(secret: string, signal?: AbortSignal) {
  checkSecret(secret);
  return parseSavedDraft(
    await request("/api/draft", "POST", { secret }, signal),
  );
}
export async function saveDraft(
  secret: string,
  state: DraftState,
  expectedRevision: number,
  board: Board,
  signal?: AbortSignal,
): Promise<SavedDraft> {
  checkSecret(secret);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
    throw new BoardClientError("INVALID_REVISION", "Invalid draft revision.");
  const saved = parseSavedDraft(
    await request(
      "/api/draft",
      "PUT",
      {
        secret,
        state: validate(state, board),
        expectedRevision,
      },
      signal,
    ),
  );
  if (!saved || saved.revision !== expectedRevision + 1)
    return invalidResponse();
  return { ...saved, state: validate(saved.state, board) };
}
