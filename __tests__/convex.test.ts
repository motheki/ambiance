/// <reference types="vite/client" />
import { createHash } from "node:crypto";
import { makeBoard } from "./fixtures/board";
import { convexTest } from "convex-test";
import { describe, expect, expectTypeOf, it } from "vitest";
import type { FunctionReturnType } from "convex/server";
import schema from "../convex/schema";
import { api, internal } from "../convex/_generated/api";
import { begin, append, publish } from "../convex/boardImport";
import {
  IMPORT_BATCH_SIZE,
  MAX_METADATA_BYTES,
  MAX_PLAYER_BYTES,
  MAX_PLAYERS,
} from "../convex/boardStore";
import type { Board, DraftState, SavedDraft } from "../src/lib/board-types";
import { initial, pick } from "../src/lib/draft";
import { resolveImportTarget } from "../scripts/import-board";

const modules = import.meta.glob("../convex/**/*.{ts,js}");
const setup = () => convexTest(schema, modules);
type Backend = ReturnType<typeof setup>;
const artifact = makeBoard();
const small = makeBoard(20);
const SECRET = "a1".repeat(32);
const OTHER_SECRET = "b2".repeat(32);
const metadata = (board: Board) => {
  const { players: _players, snapshotId: _snapshotId, ...rest } = board;
  void _players;
  void _snapshotId;
  return rest;
};
async function stage(t: Backend, board = small) {
  return await t.mutation(internal.boardImport.begin, {
    metadata: metadata(board),
    playerCount: board.players.length,
  });
}
async function importBoard(t: Backend, board = small): Promise<Board> {
  const snapshotId = await stage(t, board);
  for (
    let offset = 0;
    offset < board.players.length;
    offset += IMPORT_BATCH_SIZE
  ) {
    await t.mutation(internal.boardImport.append, {
      snapshotId,
      offset,
      players: board.players.slice(offset, offset + IMPORT_BATCH_SIZE),
    });
  }
  await t.mutation(internal.boardImport.publish, { snapshotId });
  return (await t.query(api.boards.current, {}))!;
}
const expectCode = async (promise: Promise<unknown>, code: string) => {
  await expect(promise).rejects.toThrow(code);
};

it("has the exact typed public API contracts and internal-only import functions", () => {
  expectTypeOf<
    FunctionReturnType<typeof api.boards.current>
  >().toEqualTypeOf<Board | null>();
  expectTypeOf<
    FunctionReturnType<typeof api.drafts.get>
  >().toEqualTypeOf<SavedDraft | null>();
  expectTypeOf<
    FunctionReturnType<typeof api.drafts.save>
  >().toEqualTypeOf<number>();
  for (const fn of [begin, append, publish]) {
    expect((fn as unknown as { isInternal: boolean }).isInternal).toBe(true);
    expect((fn as unknown as { isPublic?: boolean }).isPublic).not.toBe(true);
  }
});

describe("import CLI target selection (no subprocesses or live imports)", () => {
  it.each(["anonymous:anonymous-agent", "local:local-agent"])(
    "uses matched local configuration without a cloud selector: %s",
    (target) => {
      for (const requested of [undefined, target]) {
        const result = resolveImportTarget({
          requested,
          localEnvironment: { CONVEX_DEPLOYMENT: target },
        });
        expect(result.target).toBe(target);
        expect(result.cliArgs).toEqual([]);
      }
      expect(
        resolveImportTarget({
          environment: { CONVEX_DEPLOYMENT: target },
          localEnvironment: { CONVEX_DEPLOYMENT: target },
        }).cliArgs,
      ).toEqual([]);
    },
  );
  it.each(["anonymous:anonymous-agent", "local:local-agent"])(
    "requires .env.local even when a local target is supplied explicitly: %s",
    (target) => {
      expect(() => resolveImportTarget({ requested: target })).toThrow(
        ".env.local",
      );
      expect(() =>
        resolveImportTarget({ environment: { CONVEX_DEPLOYMENT: target } }),
      ).toThrow(".env.local");
    },
  );
  it("rejects process, file and requested target disagreements instead of relying on precedence", () => {
    const localEnvironment = { CONVEX_DEPLOYMENT: "anonymous:anonymous-agent" };
    for (const other of [
      "prod:production",
      "anonymous:anonymous-other",
      "local:local-agent",
    ]) {
      expect(() =>
        resolveImportTarget({ localEnvironment, requested: other }),
      ).toThrow("must agree");
      expect(() =>
        resolveImportTarget({
          localEnvironment,
          environment: { CONVEX_DEPLOYMENT: other },
        }),
      ).toThrow("must agree");
      expect(() =>
        resolveImportTarget({
          localEnvironment,
          baseEnvironment: { CONVEX_DEPLOYMENT: other },
        }),
      ).toThrow("must agree");
    }
  });
  it.each([
    "CONVEX_DEPLOY_KEY",
    "CONVEX_DEPLOYMENT_TOKEN",
    "CONVEX_SELF_HOSTED_URL",
    "CONVEX_SELF_HOSTED_ADMIN_KEY",
  ])("rejects %s overrides from every CLI env source", (key) => {
    for (const source of [
      "environment",
      "localEnvironment",
      "baseEnvironment",
    ] as const) {
      const options = {
        localEnvironment: { CONVEX_DEPLOYMENT: "anonymous:anonymous-agent" },
      };
      expect(() =>
        resolveImportTarget({
          ...options,
          [source]: { ...options.localEnvironment, [key]: "override" },
        }),
      ).toThrow(key);
    }
  });
  it.each(["dev:cloud-agent", "preview:cloud-agent"])(
    "uses the supported --deployment flag for cloud targets: %s",
    (target) => {
      expect(resolveImportTarget({ requested: target }).cliArgs).toEqual([
        "--deployment",
        "cloud-agent",
      ]);
    },
  );
  it("retains explicit production confirmation, except for a read-only dry run", () => {
    expect(() => resolveImportTarget({ requested: "prod:production" })).toThrow(
      "fresh confirmation",
    );
    expect(() =>
      resolveImportTarget({
        requested: "prod:production",
        confirmProduction: "other",
      }),
    ).toThrow("fresh confirmation");
    for (const confirmation of [
      { dryRun: true },
      { confirmProduction: "production" },
    ]) {
      expect(
        resolveImportTarget({ requested: "prod:production", ...confirmation })
          .cliArgs,
      ).toEqual(["--deployment", "production"]);
    }
  });
  it.each([
    undefined,
    "",
    "anonymous-agent",
    "unknown:agent",
    "anonymous:cloud-agent",
  ])("rejects unclassified or malformed targets: %s", (requested) => {
    expect(() => resolveImportTarget({ requested })).toThrow();
  });
});

describe("public board snapshots", () => {
  it("returns null before import and never exposes staging data", async () => {
    const t = setup();
    expect(await t.query(api.boards.current, {})).toBeNull();
    const snapshotId = await stage(t);
    expect(await t.query(api.boards.current, {})).toBeNull();
    await expectCode(
      t.mutation(internal.boardImport.publish, { snapshotId }),
      "INVALID_IMPORT",
    );
    expect(await t.query(api.boards.current, {})).toBeNull();
  });
  it("round-trips every rich field from the synthetic board, preserving player order", async () => {
    const t = setup();
    const loaded = await importBoard(t, artifact);
    expect(loaded).toEqual({ ...artifact, snapshotId: expect.any(String) });
  });
  it("supports artifacts larger than one document by storing players separately", async () => {
    const t = setup();
    const fixture = makeBoard(600);
    const players = fixture.players.map((p) => ({
      ...p,
      warnings: [...p.warnings, "Synthetic padding ".repeat(64)],
    }));
    const large = { ...fixture, players };
    expect(JSON.stringify(large).length).toBeGreaterThan(1024 * 1024);
    const loaded = await importBoard(t, large);
    expect(loaded.players).toEqual(players);
    await t.run(async (ctx) => {
      const head = await ctx.db
        .query("boardHeads")
        .withIndex("by_key", (q) => q.eq("key", "current"))
        .unique();
      const snapshot = await ctx.db.get(head!.snapshotId);
      expect(snapshot).not.toHaveProperty("players");
      expect(JSON.stringify(snapshot).length).toBeLessThan(MAX_METADATA_BYTES);
    });
  });
  it("keeps the previous board visible until atomic publication", async () => {
    const t = setup();
    const old = await importBoard(t);
    const next = { ...small, built_at: "2026-10-30T00:00:00Z" };
    const snapshotId = await stage(t, next);
    await t.mutation(internal.boardImport.append, {
      snapshotId,
      offset: 0,
      players: next.players,
    });
    expect(await t.query(api.boards.current, {})).toEqual(old);
    await t.mutation(internal.boardImport.publish, { snapshotId });
    expect(await t.query(api.boards.current, {})).toEqual({
      ...next,
      snapshotId,
    });
    await expectCode(
      t.mutation(internal.boardImport.append, {
        snapshotId,
        offset: 20,
        players: [small.players[0]],
      }),
      "INVALID_IMPORT",
    );
    await expectCode(
      t.mutation(internal.boardImport.publish, { snapshotId }),
      "INVALID_IMPORT",
    );
  });
  it("enforces bounds, valid league settings, and count agreement", async () => {
    const t = setup();
    for (const args of [
      { metadata: metadata(small), playerCount: MAX_PLAYERS + 1 },
      { metadata: metadata(small), playerCount: 0 },
      { metadata: metadata(small), playerCount: 1.5 },
      {
        metadata: {
          ...metadata(small),
          league: { ...small.league, rounds: 14 },
        },
        playerCount: 20,
      },
      {
        metadata: { ...metadata(small), league: { ...small.league, teams: 0 } },
        playerCount: 20,
      },
      {
        metadata: {
          ...metadata(small),
          warnings: ["x".repeat(MAX_METADATA_BYTES)],
        },
        playerCount: 20,
      },
      {
        metadata: {
          ...metadata(small),
          baselines: {
            ...small.baselines,
            QB: { ...small.baselines.QB, points: NaN },
          },
        },
        playerCount: 20,
      },
    ])
      await expectCode(
        t.mutation(internal.boardImport.begin, args),
        "INVALID_IMPORT",
      );
  });
  it("rejects duplicate IDs, oversized players and stale offsets atomically", async () => {
    const t = setup();
    const snapshotId = await stage(t);
    await expectCode(
      t.mutation(internal.boardImport.append, {
        snapshotId,
        offset: 0,
        players: [small.players[0], small.players[0]],
      }),
      "INVALID_IMPORT",
    );
    await expectCode(
      t.mutation(internal.boardImport.append, {
        snapshotId,
        offset: 0,
        players: [{ ...small.players[0], name: "x".repeat(MAX_PLAYER_BYTES) }],
      }),
      "INVALID_IMPORT",
    );
    await expectCode(
      t.mutation(internal.boardImport.append, {
        snapshotId,
        offset: 0,
        players: [],
      }),
      "INVALID_IMPORT",
    );
    await t.mutation(internal.boardImport.append, {
      snapshotId,
      offset: 0,
      players: [small.players[0]],
    });
    await expectCode(
      t.mutation(internal.boardImport.append, {
        snapshotId,
        offset: 0,
        players: [small.players[1]],
      }),
      "INVALID_IMPORT",
    );
    await expectCode(
      t.mutation(internal.boardImport.append, {
        snapshotId,
        offset: 1,
        players: [small.players[0]],
      }),
      "INVALID_IMPORT",
    );
    await t.mutation(internal.boardImport.append, {
      snapshotId,
      offset: 1,
      players: small.players.slice(1),
    });
    await t.mutation(internal.boardImport.publish, { snapshotId });
    expect((await t.query(api.boards.current, {}))!.players).toEqual(
      small.players,
    );
  });
});

describe("capability-private drafts", () => {
  it("returns null for an unknown capability and requires a board for saving", async () => {
    const t = setup();
    expect(await t.query(api.drafts.get, { secret: SECRET })).toBeNull();
    await expectCode(
      t.mutation(api.drafts.save, {
        secret: SECRET,
        state: initial(small),
        expectedRevision: 0,
      }),
      "BOARD_UNAVAILABLE",
    );
  });
  it("persists only a SHA-256 hash and exposes no state without the exact capability", async () => {
    const t = setup();
    const board = await importBoard(t);
    const state = pick(initial(board), board, board.players[0].id, "mine");
    expect(
      await t.mutation(api.drafts.save, {
        secret: SECRET,
        state,
        expectedRevision: 0,
      }),
    ).toBe(1);
    expect(await t.query(api.drafts.get, { secret: SECRET })).toEqual({
      state,
      revision: 1,
    });
    expect(await t.query(api.drafts.get, { secret: OTHER_SECRET })).toBeNull();
    expect(
      await t
        .withIdentity({ subject: "admin" })
        .query(api.drafts.get, { secret: OTHER_SECRET }),
    ).toBeNull();
    await t.run(async (ctx) => {
      const hash = createHash("sha256").update(SECRET).digest("hex");
      const rows = await ctx.db
        .query("drafts")
        .withIndex("by_secret_hash", (q) => q.eq("secretHash", hash))
        .take(2);
      expect(rows).toHaveLength(1);
      expect(rows[0].secretHash).toBe(hash);
      expect(rows[0]).not.toHaveProperty("secret");
      expect(JSON.stringify(rows)).not.toContain(SECRET);
    });
  });
  it.each([
    "",
    "guessable",
    "a".repeat(63),
    "a".repeat(65),
    "G".repeat(64),
    "A".repeat(64),
  ])("rejects malformed secrets %# for both operations", async (secret) => {
    const t = setup();
    await expectCode(t.query(api.drafts.get, { secret }), "INVALID_SECRET");
    await expectCode(
      t.mutation(api.drafts.save, {
        secret,
        state: initial(small),
        expectedRevision: 0,
      }),
      "INVALID_SECRET",
    );
  });
  it("isolates capabilities, including writes", async () => {
    const t = setup();
    const board = await importBoard(t);
    const first = initial(board);
    await t.mutation(api.drafts.save, {
      secret: SECRET,
      state: first,
      expectedRevision: 0,
    });
    const second = pick(first, board, board.players[0].id, "taken");
    await t.mutation(api.drafts.save, {
      secret: OTHER_SECRET,
      state: second,
      expectedRevision: 0,
    });
    expect(await t.query(api.drafts.get, { secret: SECRET })).toEqual({
      state: first,
      revision: 1,
    });
    expect(await t.query(api.drafts.get, { secret: OTHER_SECRET })).toEqual({
      state: second,
      revision: 1,
    });
  });
  it("uses revision zero only for creation and never overwrites stale saves", async () => {
    const t = setup();
    const board = await importBoard(t);
    const state = initial(board);
    await expectCode(
      t.mutation(api.drafts.save, {
        secret: SECRET,
        state,
        expectedRevision: 1,
      }),
      "REVISION_CONFLICT",
    );
    expect(
      await t.mutation(api.drafts.save, {
        secret: SECRET,
        state,
        expectedRevision: 0,
      }),
    ).toBe(1);
    const next = pick(state, board, board.players[0].id, "mine");
    expect(
      await t.mutation(api.drafts.save, {
        secret: SECRET,
        state: next,
        expectedRevision: 1,
      }),
    ).toBe(2);
    await expectCode(
      t.mutation(api.drafts.save, {
        secret: SECRET,
        state,
        expectedRevision: 1,
      }),
      "REVISION_CONFLICT",
    );
    await expectCode(
      t.mutation(api.drafts.save, {
        secret: SECRET,
        state,
        expectedRevision: 0,
      }),
      "REVISION_CONFLICT",
    );
    expect(await t.query(api.drafts.get, { secret: SECRET })).toEqual({
      state: next,
      revision: 2,
    });
  });
  it("only accepts one of two concurrent first saves", async () => {
    const t = setup();
    const board = await importBoard(t);
    const args = { secret: SECRET, state: initial(board), expectedRevision: 0 };
    const results = await Promise.allSettled([
      t.mutation(api.drafts.save, args),
      t.mutation(api.drafts.save, args),
    ]);
    expect(
      results.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      results.filter((result) => result.status === "rejected"),
    ).toHaveLength(1);
    expect((await t.query(api.drafts.get, { secret: SECRET }))!.revision).toBe(
      1,
    );
  });
  it.each([-1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
    "rejects invalid revisions %#",
    async (expectedRevision) => {
      const t = setup();
      await expectCode(
        t.mutation(api.drafts.save, {
          secret: SECRET,
          state: initial(small),
          expectedRevision,
        }),
        "INVALID_REVISION",
      );
    },
  );
  it("validates state server-side rather than trusting client claims", async () => {
    const t = setup();
    const board = await importBoard(t);
    const state = initial(board),
      id = board.players[0].id;
    const invalid: DraftState[] = [
      { ...state, seat: 0 },
      { ...state, seat: 1.5 },
      { ...state, seat: 13 },
      { ...state, picks: [{ id: "unknown", owner: "mine" }] },
      {
        ...state,
        picks: [
          { id, owner: "mine" },
          { id, owner: "taken" },
        ],
      },
      {
        ...state,
        picks: board.players
          .slice(0, 16)
          .map((p) => ({ id: p.id, owner: "mine" })),
      },
      { ...state, picks: Array(181).fill({ id, owner: "taken" }) },
    ];
    for (const value of invalid)
      await expectCode(
        t.mutation(api.drafts.save, {
          secret: SECRET,
          state: value,
          expectedRevision: 0,
        }),
        "INVALID_STATE",
      );
    expect(await t.query(api.drafts.get, { secret: SECRET })).toBeNull();
    for (const value of [
      { ...state, season: 2025 },
      { ...state, league: { ...state.league, teams: 10 } },
      { ...state, boardId: "wrong" },
    ]) {
      await expectCode(
        t.mutation(api.drafts.save, {
          secret: SECRET,
          state: value,
          expectedRevision: 0,
        }),
        "BOARD_CHANGED",
      );
    }
  });
  it("accepts original v1 backups and binds them to the current snapshot", async () => {
    const t = setup();
    const board = await importBoard(t);
    const legacy = pick(initial(small), small, small.players[0].id, "mine");
    await t.mutation(api.drafts.save, {
      secret: SECRET,
      state: legacy,
      expectedRevision: 0,
    });
    expect(await t.query(api.drafts.get, { secret: SECRET })).toEqual({
      state: { ...legacy, boardId: board.snapshotId },
      revision: 1,
    });
  });
  it("reports board changes on read and write, even when metadata and IDs are unchanged", async () => {
    const t = setup();
    const board = await importBoard(t);
    await t.mutation(api.drafts.save, {
      secret: SECRET,
      state: initial(board),
      expectedRevision: 0,
    });
    const next = await importBoard(t);
    expect(next.snapshotId).not.toBe(board.snapshotId);
    await expectCode(
      t.query(api.drafts.get, { secret: SECRET }),
      "BOARD_CHANGED",
    );
    await expectCode(
      t.mutation(api.drafts.save, {
        secret: SECRET,
        state: initial(next),
        expectedRevision: 1,
      }),
      "BOARD_CHANGED",
    );
    await expectCode(
      t.mutation(api.drafts.save, {
        secret: OTHER_SECRET,
        state: initial(board),
        expectedRevision: 0,
      }),
      "BOARD_CHANGED",
    );
    expect(
      await t.mutation(api.drafts.save, {
        secret: OTHER_SECRET,
        state: initial(next),
        expectedRevision: 0,
      }),
    ).toBe(1);
  });
});
