import { createHash } from "node:crypto";
import type { Board } from "../../src/lib/board-types";
import type { Draft } from "../../src/lib/draft";

/** Only the original API; this harness does not implement any draft rules. */
export type DraftEngine = Pick<
  typeof Draft,
  | "initial"
  | "validate"
  | "roster"
  | "counts"
  | "needs"
  | "nextPick"
  | "available"
  | "recommend"
  | "pick"
  | "undo"
>;
export const GOLDEN_PLAYER_COUNT = 360;
export const GOLDEN_SCENARIOS = [
  { seat: 1, manualOverride: false },
  { seat: 6, manualOverride: true },
  { seat: 12, manualOverride: false },
] as const;

/** Hash EVERY full recommendation list/state, not only the readable top five. */
export function traceDraft(
  engine: DraftEngine,
  board: Board,
  scenario: { seat: number; manualOverride: boolean },
) {
  let state = { ...engine.initial(board), seat: scenario.seat };
  const transcript = createHash("sha256");
  const checkpoints = [];
  const manualPicks: string[] = [];
  const total = board.league.teams * board.league.rounds;
  for (let after = 0; after <= total; after++) {
    const recommended = engine.recommend(state, board);
    const available = engine.available(state, board);
    const mine = engine.roster(state, board);
    const nextPick = engine.nextPick(state, board);
    const frame = {
      after,
      state,
      recommended: recommended.map((p) => p.id),
      available: available.map((p) => p.id),
      roster: mine.map((p) => p.id),
      counts: engine.counts(mine),
      needs: engine.needs(mine, board.league),
      nextPick,
      snake: Array.from({ length: board.league.teams }, (_, i) =>
        engine.nextPick({ ...state, seat: i + 1 }, board),
      ),
      undo: engine.undo(state),
      restored: engine.validate(JSON.parse(JSON.stringify(state)), board),
    };
    transcript.update(`${JSON.stringify(frame)}\n`);
    if (after % board.league.teams === 0)
      checkpoints.push({
        after,
        sha256: transcript.copy().digest("hex"),
        top: recommended.slice(0, 5).map((p) => p.id),
        mine: mine.length,
        nextPick,
      });
    if (after === total) break;
    const owner = nextPick === after + 1 ? "mine" : "taken";
    let candidate =
      owner === "mine"
        ? recommended[0]
        : available[(after * 7) % Math.min(11, available.length)];
    if (
      owner === "mine" &&
      scenario.manualOverride &&
      (mine.length === 1 || mine.length === 10)
    ) {
      candidate = available.find((p) => p.status === "IR")!;
      if (!candidate)
        throw new Error(
          "Golden scenario needs an IR player for manual override.",
        );
      manualPicks.push(candidate.id);
    }
    if (!candidate)
      throw new Error(`Golden scenario has no candidate at pick ${after + 1}.`);
    state = {
      ...engine.pick(state, board, candidate.id, owner),
      seat: scenario.seat,
    };
  }
  return {
    ...scenario,
    checkpoints,
    manualPicks,
    mine: state.picks.filter((p) => p.owner === "mine").map((p) => p.id),
    finalNeeds: engine.needs(engine.roster(state, board), board.league),
  };
}
