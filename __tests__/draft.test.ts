import { createHash } from "node:crypto";
import { makeBoard } from "./fixtures/board";
import {
  GOLDEN_PLAYER_COUNT,
  GOLDEN_SCENARIOS,
  traceDraft,
} from "./fixtures/legacy-trace";
import golden from "./fixtures/legacy-golden.json";
import { describe, expect, it } from "vitest";
import type { Board, BoardPlayer, DraftState } from "../src/lib/board-types";
import {
  Draft,
  createDraftSecret,
  eligible,
  exportBackup,
  importBackup,
  initial,
  needs,
  nextPick,
  pick,
  recommend,
  validate,
} from "../src/lib/draft";

const fixture = makeBoard(40);
const players: BoardPlayer[] = fixture.players.map((player, i) => ({
  ...player,
  rank: i + 1,
  ecr: i + 1,
  status: "No designation reported",
  context: {},
}));
const board: Board = { ...fixture, players };

it("snake turns at both ends and stops after the last round", () => {
  const first = { ...initial(board), seat: 1 };
  expect(nextPick(initial(board), board)).toBeNull();
  expect(nextPick(first, board)).toBe(1);
  expect(nextPick(first, board, 1)).toBe(24);
  expect(nextPick(first, board, 24)).toBe(25);
  expect(nextPick({ ...first, seat: 12 }, board, 12)).toBe(13);
  expect(nextPick(first, board, 180)).toBeNull();
});
it("successive picks and undo preserve availability without mutating state", () => {
  const original = initial(board);
  const state = pick(original, board, "0", "taken");
  expect(recommend(state, board)[0].id).toBe("1");
  expect(Draft.available(state, board).some((p) => p.id === "0")).toBe(false);
  expect(Draft.available(Draft.undo(state), board)).toHaveLength(40);
  expect(original.picks).toEqual([]);
});
it("duplicate and unknown picks cannot enter the draft", () => {
  const state = pick(initial(board), board, "0", "mine");
  expect(() => pick(state, board, "0", "taken")).toThrow();
  expect(() => pick(state, board, "missing", "mine")).toThrow();
  expect(() => pick(state, board, "1", "invalid" as "mine")).toThrow();
});
it("full PPR flex accepts RB WR TE but not QB", () => {
  expect(
    needs(
      [
        { pos: "RB" },
        { pos: "RB" },
        { pos: "RB" },
        { pos: "WR" },
        { pos: "WR" },
        { pos: "TE" },
        { pos: "QB" },
      ],
      board.league,
    ).FLEX,
  ).toBe(0);
  expect(needs([{ pos: "QB" }, { pos: "QB" }], board.league).FLEX).toBe(1);
  expect(needs([{ pos: "TE" }, { pos: "TE" }], board.league).FLEX).toBe(0);
});
it("kickers and defenses stay out of early recommendations", () => {
  expect(
    recommend(initial(board), board).some((p) => ["K", "DST"].includes(p.pos)),
  ).toBe(false);
});
it("final slots preserve mandatory kicker and defense", () => {
  const own = players.filter((p) => !["K", "DST"].includes(p.pos)).slice(0, 13);
  const state: DraftState = {
    ...initial(board),
    picks: own.map((p) => ({ id: p.id, owner: "mine" })),
  };
  expect(
    recommend(state, board).every((p) => ["K", "DST"].includes(p.pos)),
  ).toBe(true);
  expect(recommend(state, board).length).toBeGreaterThan(0);
});
it("stash restrictions are recommendations with manual override", () => {
  const stashBoard = {
    ...board,
    players: [
      { ...players[0], context: { min_round: 12 } },
      ...players.slice(1),
    ],
  };
  expect(
    recommend(initial(stashBoard), stashBoard).some((p) => p.id === "0"),
  ).toBe(false);
  expect(pick(initial(stashBoard), stashBoard, "0", "mine").picks).toHaveLength(
    1,
  );
  for (const status of ["IR", "PUP", "DNR", "Suspended"]) {
    const stash = { ...players[0], status };
    expect(eligible(stash, players.slice(0, 8), board)).toBe(false);
    expect(eligible(stash, players.slice(0, 9), board)).toBe(true);
  }
});
it("penalizes backup QBs while starters are open", () => {
  const state = pick(initial(board), board, "3", "mine");
  const ranked = recommend(state, board);
  expect(ranked.findIndex((p) => p.id === "12")).toBeLessThan(
    ranked.findIndex((p) => p.id === "9"),
  );
});
it("full rosters reject another manual selection and recommendations", () => {
  const state: DraftState = {
    ...initial(board),
    picks: players.slice(0, 15).map((p) => ({ id: p.id, owner: "mine" })),
  };
  expect(recommend(state, board)).toEqual([]);
  expect(() => pick(state, board, "15", "mine")).toThrow("full");
  expect(() =>
    validate(
      { ...state, picks: [...state.picks, { id: "15", owner: "mine" }] },
      board,
    ),
  ).toThrow("roster size");
});

describe("untrusted backups", () => {
  it("restores original version 1 and key-reordered league objects", () => {
    const state = initial(board);
    expect(importBackup(exportBackup(state), board)).toEqual(state);
    const reordered = Object.fromEntries(
      Object.entries(state.league).reverse(),
    );
    expect(validate({ ...state, league: reordered }, board)).toEqual(state);
    const persisted = { ...board, snapshotId: "snapshot-one" };
    expect(importBackup(JSON.stringify(state), persisted)).toEqual(
      initial(persisted),
    );
  });
  it("reports season, league and snapshot mismatches explicitly", () => {
    const state = initial(board);
    for (const saved of [
      { ...state, season: 2025 },
      { ...state, league: { ...state.league, teams: 10 } },
      { ...state, boardId: "another-snapshot" },
    ]) {
      expect(() => validate(saved, board)).toThrow(
        expect.objectContaining({ code: "BOARD_CHANGED" }),
      );
    }
  });
  it.each([
    null,
    [],
    {},
    { version: 2 },
    { ...initial(board), seat: undefined },
    { ...initial(board), seat: 0 },
    { ...initial(board), seat: 13 },
    { ...initial(board), seat: 1.5 },
    { ...initial(board), seat: NaN },
    { ...initial(board), picks: {} },
    { ...initial(board), picks: [null] },
    { ...initial(board), picks: [{ id: "0", owner: "bad" }] },
    { ...initial(board), picks: [{ id: "missing", owner: "mine" }] },
    {
      ...initial(board),
      picks: [
        { id: "0", owner: "mine" },
        { id: "0", owner: "taken" },
      ],
    },
    { ...initial(board), picks: Array(181).fill({ id: "0", owner: "taken" }) },
  ])("rejects malformed input %#", (saved) => {
    expect(() => validate(saved, board)).toThrow();
  });
  it("rejects malformed JSON", () => {
    expect(() => importBackup("not-json", board)).toThrow("valid JSON");
  });
});

it("matches legacy golden traces over three complete synthetic snake drafts", () => {
  const board = makeBoard(GOLDEN_PLAYER_COUNT);
  expect(board.players).toHaveLength(golden.playerCount);
  expect(createHash("sha256").update(JSON.stringify(board)).digest("hex")).toBe(
    golden.fixtureSha256,
  );
  expect(golden.scenarios).toHaveLength(GOLDEN_SCENARIOS.length);
  for (const [index, scenario] of GOLDEN_SCENARIOS.entries()) {
    expect(traceDraft(Draft, board, scenario)).toEqual(golden.scenarios[index]);
  }
  const completed: DraftState = {
    ...initial(board),
    picks: board.players
      .slice(0, board.league.teams * board.league.rounds)
      .map((p) => ({ id: p.id, owner: "taken" })),
  };
  expect(() => pick(completed, board, board.players[180].id, "taken")).toThrow(
    "complete",
  );
});

it("generates independent 256-bit browser capabilities", () => {
  const a = createDraftSecret(),
    b = createDraftSecret();
  expect(a).toMatch(/^[0-9a-f]{64}$/);
  expect(b).toMatch(/^[0-9a-f]{64}$/);
  expect(a).not.toBe(b);
});
