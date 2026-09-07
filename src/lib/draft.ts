import type {
  Board,
  BoardLeague,
  BoardPlayer,
  DraftPick,
  DraftState,
  PickOwner,
} from "./board-types";
import type { Player, Position } from "./model";
export type {
  DraftPick,
  DraftState,
  PickOwner,
  SavedDraft,
} from "./board-types";

export const VERSION = 1;
const FLEX_POSITIONS: readonly Position[] = ["RB", "WR", "TE"];
const RESERVE_ROUND = 10;
const BACKUP_PENALTY_ROUNDS = 2;
const POSITION_KEYS = {
  QB: "qb",
  RB: "rb",
  WR: "wr",
  TE: "te",
  K: "kicker",
  DST: "dst",
} as const;
const POSITIONS = Object.keys(POSITION_KEYS) as Position[];
const LEAGUE_KEYS = [
  "teams",
  "qb",
  "rb",
  "wr",
  "te",
  "flex",
  "bench",
  "kicker",
  "dst",
  "pass_td",
  "rounds",
] as const;
export type DraftBoard = Pick<
  Board,
  "season" | "league" | "players" | "snapshotId"
>;
type Positioned = Pick<Player, "pos">;
export type PositionCounts = Record<Position, number>;
export type RosterNeeds = PositionCounts & { FLEX: number };

export class DraftValidationError extends Error {
  constructor(
    public readonly code: "INVALID_STATE" | "BOARD_CHANGED",
    message: string,
  ) {
    super(message);
    this.name = "DraftValidationError";
  }
}
const invalid = (message: string): never => {
  throw new DraftValidationError("INVALID_STATE", message);
};
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function initial(board: DraftBoard): DraftState {
  return {
    version: VERSION,
    season: board.season,
    league: { ...board.league },
    seat: null,
    picks: [],
    ...(board.snapshotId ? { boardId: board.snapshotId } : {}),
  };
}

/** Validate untrusted JSON, canonicalize it, and bind legacy backups to this board. */
export function validate(saved: unknown, board: DraftBoard): DraftState {
  if (!object(saved)) return invalid("Invalid draft backup.");
  if (saved.version !== VERSION)
    return invalid("Unsupported draft backup version.");
  if (
    saved.season !== board.season ||
    !object(saved.league) ||
    !LEAGUE_KEYS.every(
      (key) =>
        (saved.league as Record<string, unknown>)[key] === board.league[key],
    )
  ) {
    throw new DraftValidationError(
      "BOARD_CHANGED",
      "This backup belongs to another season or league setup.",
    );
  }
  if (saved.boardId !== undefined && saved.boardId !== board.snapshotId) {
    throw new DraftValidationError(
      "BOARD_CHANGED",
      "This draft belongs to a different board snapshot. Start a new draft or explicitly import a legacy backup.",
    );
  }
  if (
    saved.seat !== null &&
    (typeof saved.seat !== "number" ||
      !Number.isInteger(saved.seat) ||
      saved.seat < 1 ||
      saved.seat > board.league.teams)
  ) {
    return invalid("Invalid draft position.");
  }
  if (
    !Array.isArray(saved.picks) ||
    saved.picks.length > board.league.teams * board.league.rounds
  ) {
    return invalid("Invalid draft length.");
  }
  const ids = new Set(board.players.map((p) => p.id));
  const seen = new Set<string>();
  const picks: DraftPick[] = [];
  for (const pick of saved.picks) {
    if (
      !object(pick) ||
      typeof pick.id !== "string" ||
      !ids.has(pick.id) ||
      seen.has(pick.id) ||
      (pick.owner !== "mine" && pick.owner !== "taken")
    ) {
      return invalid(
        "Backup contains an unknown or duplicate pick, or invalid owner.",
      );
    }
    seen.add(pick.id);
    picks.push({ id: pick.id, owner: pick.owner });
  }
  if (picks.filter((p) => p.owner === "mine").length > board.league.rounds)
    return invalid("Backup exceeds your roster size.");
  return { ...initial(board), seat: saved.seat as number | null, picks };
}

export function roster(state: DraftState, board: DraftBoard): BoardPlayer[] {
  const mine = new Set(
    state.picks.filter((p) => p.owner === "mine").map((p) => p.id),
  );
  return board.players.filter((p) => mine.has(p.id));
}
export function counts(players: readonly Positioned[]): PositionCounts {
  return Object.fromEntries(
    POSITIONS.map((pos) => [pos, players.filter((p) => p.pos === pos).length]),
  ) as PositionCounts;
}
export function needs(
  players: readonly Positioned[],
  league: BoardLeague,
): RosterNeeds {
  const have = counts(players);
  const missing = Object.fromEntries(
    POSITIONS.map((pos) => [
      pos,
      Math.max(0, league[POSITION_KEYS[pos]] - have[pos]),
    ]),
  ) as RosterNeeds;
  const extras = FLEX_POSITIONS.reduce(
    (sum, pos) => sum + Math.max(0, have[pos] - league[POSITION_KEYS[pos]]),
    0,
  );
  missing.FLEX = Math.max(0, league.flex - extras);
  return missing;
}
export function nextPick(
  state: DraftState,
  board: DraftBoard,
  after = state.picks.length,
): number | null {
  if (!state.seat) return null;
  for (let round = 1; round <= board.league.rounds; round++) {
    const slot = round % 2 ? state.seat : board.league.teams + 1 - state.seat;
    const pickNumber = (round - 1) * board.league.teams + slot;
    if (pickNumber > after) return pickNumber;
  }
  return null;
}
export function eligible(
  player: BoardPlayer,
  mine: readonly Positioned[],
  board: DraftBoard,
): boolean {
  const league = board.league;
  const left = league.rounds - mine.length;
  if (left <= 0) return false;
  const missing = needs(mine, league);
  const required = Object.values(missing).reduce((a, b) => a + b, 0);
  const fits =
    missing[player.pos] > 0 ||
    (missing.FLEX > 0 && FLEX_POSITIONS.includes(player.pos));
  if (required >= left && !fits) return false;
  if (player.pos === "K" || player.pos === "DST") {
    if (!missing[player.pos]) return false;
    return (
      left <= missing.K + missing.DST ||
      mine.length >= league.rounds - league.kicker - league.dst
    );
  }
  const minimum =
    player.context.min_round ||
    (["IR", "PUP", "DNR", "Suspended"].includes(player.status)
      ? RESERVE_ROUND
      : 0);
  return mine.length + 1 >= minimum;
}
export function available(state: DraftState, board: DraftBoard): BoardPlayer[] {
  const picked = new Set(state.picks.map((p) => p.id));
  return board.players.filter((p) => !picked.has(p.id));
}
export function recommend(state: DraftState, board: DraftBoard): BoardPlayer[] {
  const mine = roster(state, board);
  const have = counts(mine);
  const missing = needs(mine, board.league);
  const openStarters = (["QB", "RB", "WR", "TE", "FLEX"] as const).some(
    (pos) => missing[pos] > 0,
  );
  const priority = (p: BoardPlayer): number => {
    const baseline = p.pos === "K" || p.pos === "DST" ? p.ecr : p.rank;
    const filled = have[p.pos] >= board.league[POSITION_KEYS[p.pos]];
    const fitsFlex = FLEX_POSITIONS.includes(p.pos) && missing.FLEX > 0;
    const penalty =
      openStarters && filled && !fitsFlex
        ? board.league.teams * BACKUP_PENALTY_ROUNDS
        : 0;
    return baseline + penalty;
  };
  return available(state, board)
    .filter((p) => eligible(p, mine, board))
    .sort((a, b) => priority(a) - priority(b) || a.rank - b.rank);
}
/** Manual selections intentionally override recommendation eligibility, as in v1. */
export function pick(
  state: DraftState,
  board: DraftBoard,
  id: string,
  owner: PickOwner,
): DraftState {
  const checked = validate(state, board);
  if (owner !== "mine" && owner !== "taken")
    return invalid("Invalid pick owner.");
  if (!board.players.some((p) => p.id === id))
    return invalid("Unknown player.");
  if (checked.picks.some((p) => p.id === id))
    return invalid("Player already drafted.");
  if (checked.picks.length >= board.league.teams * board.league.rounds)
    return invalid("Draft is complete.");
  if (owner === "mine" && roster(checked, board).length >= board.league.rounds)
    return invalid("Your roster is full.");
  return { ...checked, picks: [...checked.picks, { id, owner }] };
}
export function undo(state: DraftState): DraftState {
  return { ...state, picks: state.picks.slice(0, -1) };
}
export function importBackup(json: string, board: DraftBoard): DraftState {
  let saved: unknown;
  try {
    saved = JSON.parse(json);
  } catch {
    return invalid("Backup is not valid JSON.");
  }
  return validate(saved, board);
}
export function exportBackup(state: DraftState): string {
  return JSON.stringify(state, null, 2);
}
/** Keep this bearer capability private (localStorage is acceptable; URLs/logs are not). */
export function createDraftSecret(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
export const Draft = Object.freeze({
  initial,
  validate,
  roster,
  counts,
  needs,
  nextPick,
  eligible,
  available,
  recommend,
  pick,
  undo,
  importBackup,
  exportBackup,
});
