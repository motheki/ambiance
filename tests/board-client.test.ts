import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BoardClientError,
  getBoard,
  getDraft,
  parseBoard,
  parseSavedDraft,
  saveDraft,
} from "../src/lib/board-client";
import type { Board, DraftState } from "../src/lib/board-types";
import { initial } from "../src/lib/draft";
import { makeBoard } from "./fixtures/board";

// Synthetic only: never read environment credentials, browser storage or real data.
const secret = "a".repeat(64);
const otherSecret = "b".repeat(64);
const board = (): Board => ({
  ...makeBoard(),
  snapshotId: "synthetic-snapshot",
});
const saved = () => ({ state: initial(board()), revision: 1 });
const invalidResponse = {
  name: "BoardClientError",
  code: "INVALID_RESPONSE",
  message: "The API returned invalid data.",
};
const transportError = (code: string) => ({
  name: "BoardClientError",
  code,
  message: "The request could not be confirmed.",
});
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new Error("Unexpected synthetic request"));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function reply(value: unknown, status = 200) {
  fetchMock.mockResolvedValueOnce(Response.json(value, { status }));
}
function expectRequest(index: number, path: string, method: string) {
  const [url, options] = fetchMock.mock.calls[index];
  // Never diff a raw request or body: even tests should not teach credential logging.
  expect(url === path).toBe(true);
  expect({
    method: options?.method,
    cache: options?.cache,
    mode: options?.mode,
    credentials: options?.credentials,
    redirect: options?.redirect,
    signal: options?.signal instanceof AbortSignal,
  }).toEqual({
    method,
    cache: "no-store",
    mode: "same-origin",
    credentials: "same-origin",
    redirect: "error",
    signal: true,
  });
  expect(
    JSON.stringify(options?.headers) ===
      JSON.stringify({
        Accept: "application/json",
        ...(method === "GET" ? {} : { "Content-Type": "application/json" }),
      }),
  ).toBe(true);
  return options!;
}

describe("parseBoard", () => {
  it("accepts null and the complete synthetic published board without mutation", () => {
    expect(parseBoard(null)).toBeNull();
    const value = board();
    const original = structuredClone(value);
    expect(parseBoard(value)).toEqual(original);
    expect(value).toEqual(original);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  const cases: [string, (value: Board) => unknown][] = [
    ["missing object", () => undefined],
    ["array", () => []],
    ["missing fields", () => ({})],
    ["missing snapshot", (b) => ({ ...b, snapshotId: undefined })],
    ["empty snapshot", (b) => ({ ...b, snapshotId: "" })],
    ["fractional season", (b) => ({ ...b, season: 2026.5 })],
    [
      "inconsistent rounds",
      (b) => ({ ...b, league: { ...b.league, rounds: 1 } }),
    ],
    ["invalid league", (b) => ({ ...b, league: { ...b.league, teams: 0 } })],
    [
      "empty players",
      (b) => ({ ...b, players: [], coverage: { ...b.coverage, players: 0 } }),
    ],
    [
      "too many players",
      (b) => ({
        ...b,
        players: makeBoard(2001).players,
        coverage: { ...b.coverage, players: 2001 },
      }),
    ],
    [
      "duplicate IDs",
      (b) => ({
        ...b,
        players: [b.players[0], b.players[0]],
        coverage: { ...b.coverage, players: 2 },
      }),
    ],
    [
      "coverage mismatch",
      (b) => ({ ...b, coverage: { ...b.coverage, players: 1 } }),
    ],
    [
      "negative coverage",
      (b) => ({ ...b, coverage: { ...b.coverage, adp: -1 } }),
    ],
    [
      "fractional coverage",
      (b) => ({ ...b, coverage: { ...b.coverage, teams: 1.5 } }),
    ],
    [
      "invalid source",
      (b) => ({
        ...b,
        sources: { synthetic: { ...b.sources.synthetic, status: "unknown" } },
      }),
    ],
    ...[
      ["empty ID", { id: "" }],
      ["zero rank", { rank: 0 }],
      ["fractional rank", { rank: 1.5 }],
      ["invalid position", { pos: "INVALID" }],
      ["non-finite score", { score: Infinity }],
      [
        "NaN projection",
        { projection: { ...board().players[0].projection, points: NaN } },
      ],
      ["invalid history", { history: { "2025": { games: "16" } } }],
      [
        "invalid injury history",
        {
          injury_history: [
            { season: 2025, injuries: [1], out_weeks: 0, report_weeks: 1 },
          ],
        },
      ],
      ["invalid optional news", { news: { url: 5 } }],
    ].map(
      ([label, patch]) =>
        [
          label,
          (b: Board) => ({
            ...b,
            players: [
              { ...b.players[0], ...(patch as object) },
              ...b.players.slice(1),
            ],
          }),
        ] as [string, (value: Board) => unknown],
    ),
  ];
  it.each(cases)("rejects %s", (_label, change) => {
    expect(() => parseBoard(change(board()))).toThrowError(
      expect.objectContaining(invalidResponse),
    );
  });
});

describe("parseSavedDraft", () => {
  it("accepts null and preserves old-snapshot picks for recovery, stripping extras", () => {
    expect(parseSavedDraft(null)).toBeNull();
    const state = {
      ...initial(board()),
      boardId: "previous-snapshot",
      seat: 3,
      picks: [{ id: "not-in-current-board", owner: "mine" as const }],
    };
    const payload = { revision: 7, state: { ...state, ignored: true } };
    expect(parseSavedDraft(payload)).toEqual({ revision: 7, state });
    expect(payload.state.ignored).toBe(true);
  });

  const cases: [string, () => unknown][] = [
    ["missing object", () => undefined],
    ["zero revision", () => ({ ...saved(), revision: 0 })],
    ["negative revision", () => ({ ...saved(), revision: -1 })],
    ["fractional revision", () => ({ ...saved(), revision: 1.5 })],
    [
      "unsafe revision",
      () => ({ ...saved(), revision: Number.MAX_SAFE_INTEGER + 1 }),
    ],
    ...[
      ["unsupported version", { version: 2 }],
      ["missing board ID", { boardId: undefined }],
      ["empty board ID", { boardId: "" }],
      ["fractional season", { season: 2026.5 }],
      ["invalid league", { league: { ...board().league, rounds: 1 } }],
      ["invalid seat", { seat: 13 }],
      [
        "duplicate picks",
        {
          picks: [
            { id: "0", owner: "mine" },
            { id: "0", owner: "taken" },
          ],
        },
      ],
      ["invalid owner", { picks: [{ id: "0", owner: "other" }] }],
      [
        "oversized roster",
        {
          picks: Array.from({ length: 16 }, (_, i) => ({
            id: String(i),
            owner: "mine",
          })),
        },
      ],
      [
        "too many picks",
        {
          picks: Array.from({ length: 181 }, (_, i) => ({
            id: String(i),
            owner: "taken",
          })),
        },
      ],
    ].map(
      ([label, patch]) =>
        [
          label,
          () => ({
            revision: 1,
            state: { ...saved().state, ...(patch as object) },
          }),
        ] as [string, () => unknown],
    ),
  ];
  it.each(cases)("rejects %s", (_label, value) => {
    expect(() => parseSavedDraft(value())).toThrowError(
      expect.objectContaining(invalidResponse),
    );
  });
});

describe("same-origin stateless transport", () => {
  it("reads the complete board with no credentials in its URL, headers or body", async () => {
    const value = board();
    reply(value);
    await expect(getBoard()).resolves.toEqual(value);
    expect(expectRequest(0, "/api/board", "GET").body).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("uses POST reads and revision-checked PUT saves without retaining draft state", async () => {
    const value = board();
    const state = {
      ...initial(value),
      seat: 2,
      picks: [{ id: "0", owner: "mine" as const }],
    };
    const original = structuredClone(state);
    reply(null);
    reply({ revision: 1, state });
    reply(null);
    await expect(getDraft(secret)).resolves.toBeNull();
    await expect(saveDraft(secret, state, 0, value)).resolves.toEqual({
      revision: 1,
      state,
    });
    await expect(getDraft(otherSecret)).resolves.toBeNull();
    for (const [index, method, key] of [
      [0, "POST", secret],
      [1, "PUT", secret],
      [2, "POST", otherSecret],
    ] as const) {
      const options = expectRequest(index, "/api/draft", method);
      const body = JSON.parse(String(options.body));
      expect(body.secret === key).toBe(true);
      expect(Object.keys(body).sort()).toEqual(
        method === "POST"
          ? ["secret"]
          : ["expectedRevision", "secret", "state"],
      );
      if (method === "PUT") {
        expect(body.expectedRevision).toBe(0);
        expect(body.state).toEqual(original);
      }
    }
    expect(state).toEqual(original);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(["", "a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64)])(
    "rejects invalid key case %# before either draft operation reaches fetch",
    async (key) => {
      await expect(getDraft(key)).rejects.toMatchObject({
        code: "INVALID_SECRET",
      });
      await expect(
        saveDraft(key, initial(board()), 0, board()),
      ).rejects.toMatchObject({ code: "INVALID_SECRET" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid expected revision %s locally",
    async (revision) => {
      await expect(
        saveDraft(secret, initial(board()), revision, board()),
      ).rejects.toMatchObject({ code: "INVALID_REVISION" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it.each([
    [
      "unknown pick",
      { picks: [{ id: "unknown", owner: "mine" }] },
      "INVALID_STATE",
    ],
    ["old board", { boardId: "old-snapshot" }, "BOARD_CHANGED"],
    ["invalid seat", { seat: 0 }, "INVALID_STATE"],
  ])("rejects %s before saving", async (_label, patch, code) => {
    await expect(
      saveDraft(
        secret,
        { ...initial(board()), ...(patch as Partial<DraftState>) },
        0,
        board(),
      ),
    ).rejects.toMatchObject({ code });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([null, { ...saved(), revision: 2 }, { ...saved(), revision: 0 }])(
    "requires exactly the next confirmed revision (case %#)",
    async (response) => {
      reply(response);
      await expect(
        saveDraft(secret, initial(board()), 0, board()),
      ).rejects.toMatchObject(invalidResponse);
    },
  );
  it.each([
    ["BOARD_CHANGED", { boardId: "old-snapshot" }],
    ["INVALID_STATE", { picks: [{ id: "unknown", owner: "taken" }] }],
  ])(
    "revalidates confirmed state against the active board: %s",
    async (code, patch) => {
      reply({
        revision: 1,
        state: { ...initial(board()), ...(patch as object) },
      });
      await expect(
        saveDraft(secret, initial(board()), 0, board()),
      ).rejects.toMatchObject({ code });
    },
  );
  it("validates successful read responses instead of trusting JSON", async () => {
    reply({});
    await expect(getBoard()).rejects.toMatchObject(invalidResponse);
    reply({ revision: 0, state: initial(board()) });
    await expect(getDraft(secret)).rejects.toMatchObject(invalidResponse);
  });

  it.each([
    [409, "REVISION_CONFLICT", "Another write conflicted with this save."],
    [409, "BOARD_CHANGED", "The board snapshot changed."],
    [503, "BACKEND_UNAVAILABLE", "The backend is unavailable."],
  ])(
    "preserves structured API error %s/%s without retries",
    async (status, code, message) => {
      reply({ code, message }, status);
      await expect(
        saveDraft(secret, initial(board()), 0, board()),
      ).rejects.toMatchObject({ name: "BoardClientError", code, message });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );
  it("rejects an unstructured HTTP error without exposing its body", async () => {
    reply({ detail: "synthetic-internal-detail" }, 500);
    await expect(getBoard()).rejects.toMatchObject(invalidResponse);
  });
  it("normalizes malformed JSON and network failures without leaking their details", async () => {
    fetchMock.mockResolvedValueOnce(new Response("synthetic-invalid-json"));
    await expect(getBoard()).rejects.toMatchObject(
      transportError("NETWORK_ERROR"),
    );
    fetchMock.mockRejectedValueOnce(
      new Error("synthetic-sensitive-transport-detail"),
    );
    await expect(getDraft(secret)).rejects.toMatchObject(
      transportError("NETWORK_ERROR"),
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  function abortableFetch() {
    fetchMock.mockImplementation(
      (_url, options) =>
        new Promise((_resolve, reject) => {
          const abort = () =>
            reject(new DOMException("Synthetic cancellation", "AbortError"));
          if (options?.signal?.aborted) abort();
          else
            options?.signal?.addEventListener("abort", abort, { once: true });
        }),
    );
  }
  it.each(["before", "during"])(
    "propagates cancellation %s fetch and removes the caller listener",
    async (when) => {
      abortableFetch();
      const controller = new AbortController();
      const removed = vi.spyOn(controller.signal, "removeEventListener");
      if (when === "before") controller.abort();
      const result = expect(
        getDraft(secret, controller.signal),
      ).rejects.toMatchObject(transportError("REQUEST_ABORTED"));
      if (when === "during") controller.abort();
      await result;
      expect(removed).toHaveBeenCalledWith("abort", expect.any(Function));
      expect(vi.getTimerCount()).toBe(0);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );
  it("aborts an unconfirmed save at 15 seconds without replaying it", async () => {
    abortableFetch();
    const promise = saveDraft(secret, initial(board()), 0, board());
    const result = expect(promise).rejects.toMatchObject(
      transportError("REQUEST_ABORTED"),
    );
    await vi.advanceTimersByTimeAsync(14_999);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("cleans up after success so later cancellation cannot abort a finished request", async () => {
    const controller = new AbortController();
    reply(null);
    await expect(getBoard(controller.signal)).resolves.toBeNull();
    controller.abort();
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("exposes a stable error type and code", () => {
    const error = new BoardClientError(
      "INVALID_RESPONSE",
      "The API returned invalid data.",
    );
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject(invalidResponse);
  });
});
