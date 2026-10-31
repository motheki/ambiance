import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { makeBoard } from "./fixtures/board";
import { initial } from "../src/lib/draft";
import {
  connectionConfig,
  createMotherDuck,
  isConfigured,
  MAX_DRAFT_BYTES,
  secretHash,
  sqlFor,
  type SqlClient,
} from "../src/lib/motherduck";
import { validateBoardImport } from "../src/lib/motherduck-validation";

const env = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "test_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "synthetic-token-not-a-credential",
};
const secret = "a".repeat(64);
const board = { ...makeBoard(), snapshotId: "snapshot-1" };
const sql = sqlFor(env.AMBIANCE_MOTHERDUCK_DATABASE);
type Row = Record<string, unknown>;
type Store = {
  epoch: number;
  current: string | null;
  boards: Map<string, Row>;
  drafts: Map<string, Row>;
};

/** SQL-contract fake with snapshot isolation and commit-time write/write conflicts.
 * Separate clients share only the simulated database, not an application lock.
 */
function harness() {
  let store: Store = {
    epoch: 0,
    current: board.snapshotId,
    boards: new Map([
      [
        board.snapshotId,
        { snapshot_id: board.snapshotId, board_json: JSON.stringify(board) },
      ],
    ]),
    drafts: new Map(),
  };
  const calls: { text: string; values: unknown[] }[] = [];
  const clients: SqlClient[] = [];
  let failure: { text: string; error: unknown } | undefined;
  const factory = vi.fn(() => {
    let tx: Store | undefined;
    let originalEpoch = -1;
    let wrote = false;
    const client: SqlClient = {
      connect: vi.fn(async () => {}),
      end: vi.fn(async () => {}),
      query: vi.fn(async (text: string, values: unknown[] = []) => {
        calls.push({ text, values });
        if (failure?.text === text) throw failure.error;
        if (text === "BEGIN TRANSACTION") {
          tx = structuredClone(store);
          originalEpoch = store.epoch;
          wrote = false;
          return { rows: [] };
        }
        if (text === "ROLLBACK") {
          tx = undefined;
          return { rows: [] };
        }
        if (text === "COMMIT") {
          if (wrote && originalEpoch !== store.epoch)
            throw new Error("TransactionContext Error: Conflict on update!");
          if (tx && wrote) store = tx;
          tx = undefined;
          return { rows: [] };
        }
        const data = tx ?? store;
        const rows: Row[] = [];
        if (text === sql.current) {
          const row = data.current && data.boards.get(data.current);
          if (row) rows.push(row);
        } else if (text === sql.readDraft) {
          const row = data.drafts.get(String(values[0]));
          if (row) rows.push({ ...row, current_snapshot_id: data.current });
        } else if (text === sql.guard) {
          if (data.current === values[0]) {
            data.epoch++;
            wrote = true;
            rows.push({ snapshot_id: data.current });
          }
        } else if (text === sql.insertDraft) {
          const [hash, snapshot, state] = values;
          if (!data.drafts.has(String(hash))) {
            data.drafts.set(String(hash), {
              snapshot_id: snapshot,
              state_json: state,
              revision: 1,
            });
            wrote = true;
            rows.push({ revision: "1" });
          }
        } else if (text === sql.updateDraft) {
          const [hash, snapshot, state, revision] = values;
          const previous = data.drafts.get(String(hash));
          if (
            previous &&
            previous.snapshot_id === snapshot &&
            previous.revision === revision
          ) {
            const next = Number(revision) + 1;
            data.drafts.set(String(hash), {
              ...previous,
              state_json: state,
              revision: next,
            });
            wrote = true;
            rows.push({ revision: String(next) });
          }
        } else if (text === sql.insertBoard) {
          data.boards.set(String(values[0]), {
            snapshot_id: values[0],
            board_json: values[1],
          });
          wrote = true;
        } else if (text === sql.publish) {
          data.current = String(values[0]);
          data.epoch++;
          wrote = true;
          rows.push({ snapshot_id: data.current });
        } else if (!sql.migrate.includes(text))
          throw new Error(`Unexpected test SQL: ${text}`);
        return { rows };
      }),
    };
    clients.push(client);
    return client;
  });
  return {
    api: createMotherDuck({ environment: env, clientFactory: factory }),
    otherApi: createMotherDuck({ environment: env, clientFactory: factory }),
    factory,
    calls,
    clients,
    store: () => store,
    fail: (text: string, error: unknown) => {
      failure = { text, error };
    },
  };
}

describe("MotherDuck configuration and capability isolation", () => {
  it("requires explicit regional host/database, verifies TLS, ignores PG overrides", () => {
    expect(isConfigured({})).toBe(false);
    expect(
      isConfigured({ ...env, AMBIANCE_MOTHERDUCK_HOST: "attacker.test" }),
    ).toBe(false);
    expect(
      isConfigured({
        ...env,
        AMBIANCE_MOTHERDUCK_DATABASE: 'x"; DROP TABLE x',
      }),
    ).toBe(false);
    expect(
      connectionConfig({
        ...env,
        PGHOST: "attacker.test",
        PGSSLMODE: "disable",
      }),
    ).toMatchObject({
      host: env.AMBIANCE_MOTHERDUCK_HOST,
      user: "postgres",
      port: 5432,
      ssl: { rejectUnauthorized: true },
      options: "--attach_mode=single",
      connectionTimeoutMillis: 10000,
      query_timeout: 30000,
    });
  });
  it("hashes only valid lowercase hex capabilities", () => {
    expect(secretHash(secret)).toBe(
      createHash("sha256").update(secret).digest("hex"),
    );
    for (const value of [
      undefined,
      null,
      1,
      "short",
      "A".repeat(64),
      "g".repeat(64),
    ])
      expect(() => secretHash(value)).toThrow();
  });
  it("validates capability and revision before connecting", async () => {
    const h = harness();
    await expect(h.api.getDraft("bad")).rejects.toMatchObject({
      code: "INVALID_SECRET",
    });
    for (const revision of [
      -1,
      1.5,
      NaN,
      Infinity,
      Number.MAX_SAFE_INTEGER,
      "0",
      undefined,
    ]) {
      await expect(
        h.api.saveDraft(secret, initial(board), revision),
      ).rejects.toMatchObject({ code: "INVALID_REVISION" });
    }
    await expect(
      h.api.saveDraft(secret, { excess: "x".repeat(MAX_DRAFT_BYTES) }, 0),
    ).rejects.toMatchObject({ code: "INVALID_STATE" });
    expect(h.factory).not.toHaveBeenCalled();
  });
});

describe("draft storage and atomic concurrency", () => {
  it("returns Board/null and SavedDraft/null without capability material", async () => {
    const h = harness();
    expect(await h.api.getBoard()).toEqual(board);
    expect(await h.api.getDraft(secret)).toBeNull();
    expect(await h.api.saveDraft(secret, initial(board), 0)).toEqual({
      state: initial(board),
      revision: 1,
    });
    expect(await h.api.getDraft(secret)).toEqual({
      state: initial(board),
      revision: 1,
    });
    expect(await h.api.getDraft("b".repeat(64))).toBeNull();
    expect(JSON.stringify(h.calls)).not.toContain(secret);
    expect([...h.store().drafts.keys()]).toEqual([secretHash(secret)]);
    expect(h.factory).toHaveBeenCalledTimes(5);
    for (const client of h.clients) {
      expect(client.connect).toHaveBeenCalledOnce();
      expect(client.end).toHaveBeenCalledOnce();
    }
    h.store().current = null;
    expect(await h.api.getBoard()).toBeNull();
  });
  it("canonicalizes legacy backups, rejects bad picks and does not overwrite on stale revisions", async () => {
    const h = harness();
    const legacy = initial(makeBoard());
    expect((await h.api.saveDraft(secret, legacy, 0)).state.boardId).toBe(
      board.snapshotId,
    );
    const changed = { ...initial(board), seat: 2 };
    expect((await h.api.saveDraft(secret, changed, 1)).revision).toBe(2);
    for (const revision of [0, 1, 3])
      await expect(
        h.api.saveDraft(secret, initial(board), revision),
      ).rejects.toMatchObject({ code: "REVISION_CONFLICT", status: 409 });
    await expect(
      h.api.saveDraft(
        secret,
        { ...changed, picks: [{ id: "missing", owner: "mine" }] },
        2,
      ),
    ).rejects.toMatchObject({ code: "INVALID_STATE" });
    await expect(
      h.api.saveDraft(
        secret,
        {
          ...changed,
          picks: [
            { id: "0", owner: "mine" },
            { id: "0", owner: "taken" },
          ],
        },
        2,
      ),
    ).rejects.toMatchObject({ code: "INVALID_STATE" });
    expect(await h.api.getDraft(secret)).toEqual({
      state: changed,
      revision: 2,
    });
    expect(h.calls.filter((c) => c.text === "ROLLBACK")).toHaveLength(5);
  });
  it("uses revision and snapshot predicates in the SQL, not just an application read/check", () => {
    expect(sql.updateDraft).toContain(
      "secret_hash = $1 AND snapshot_id = $2 AND revision = $4",
    );
    expect(sql.insertDraft).toContain("WHERE NOT EXISTS");
    // MotherDuck PG cannot infer result types for INSERT ... SELECT parameters.
    expect(sql.insertDraft).toContain(
      "SELECT CAST($1 AS VARCHAR), CAST($2 AS VARCHAR), CAST($3 AS VARCHAR)",
    );
    expect(sql.guard).toContain("SET write_epoch = write_epoch + 1");
    expect(sql.guard).toContain("snapshot_id = $1 RETURNING");
    expect(sql.migrate.join("\n")).toContain("secret_hash VARCHAR PRIMARY KEY");
    expect(Object.values(sql).flat().join("\n")).not.toMatch(
      /FOR UPDATE|pg_|advisory|CREATE OR REPLACE|DROP |TRUNCATE /i,
    );
  });
  it.each([0, 1])(
    "allows one winner for concurrent revision %s saves from separate clients",
    async (revision) => {
      const h = harness();
      if (revision) await h.api.saveDraft(secret, initial(board), 0);
      const results = await Promise.allSettled([
        h.api.saveDraft(secret, { ...initial(board), seat: 1 }, revision),
        h.otherApi.saveDraft(secret, { ...initial(board), seat: 2 }, revision),
      ]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const failure = results.find(
        (r) => r.status === "rejected",
      ) as PromiseRejectedResult;
      expect(failure.reason).toMatchObject({
        code: "REVISION_CONFLICT",
        status: 409,
      });
      expect((await h.api.getDraft(secret))?.revision).toBe(revision + 1);
    },
  );
  it("rolls back duplicate-key and commit conflicts without retry", async () => {
    for (const text of [sql.insertDraft, "COMMIT"]) {
      const h = harness();
      h.fail(text, { code: "23505", message: "sensitive driver detail" });
      await expect(
        h.api.saveDraft(secret, initial(board), 0),
      ).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
      expect(h.store().drafts.size).toBe(0);
      expect(h.factory).toHaveBeenCalledOnce();
      expect(h.calls.at(-1)?.text).toBe("ROLLBACK");
    }
  });
  it("sanitizes driver/commit errors, rolls back, closes clients, and never retries ambiguous commits", async () => {
    const h = harness();
    h.fail("COMMIT", new Error(`${env.AMBIANCE_MOTHERDUCK_TOKEN} ${secret}`));
    await expect(
      h.api.saveDraft(secret, initial(board), 0),
    ).rejects.toMatchObject({
      code: "BACKEND_UNAVAILABLE",
      message: "The backend is unavailable. Please try again.",
    });
    expect(h.store().drafts.size).toBe(0);
    expect(h.calls.at(-1)?.text).toBe("ROLLBACK");
    expect(h.clients[0].end).toHaveBeenCalledOnce();
    expect(h.factory).toHaveBeenCalledOnce();
  });
  it("rejects explicit and persisted snapshot mismatches", async () => {
    const h = harness();
    await expect(
      h.api.saveDraft(secret, { ...initial(board), boardId: "old" }, 0),
    ).rejects.toMatchObject({ code: "BOARD_CHANGED" });
    await h.api.saveDraft(secret, initial(board), 0);
    const id = await h.api.importBoard(makeBoard());
    expect(id).not.toBe(board.snapshotId);
    await expect(h.api.getDraft(secret)).rejects.toMatchObject({
      code: "BOARD_CHANGED",
    });
    await expect(
      h.api.saveDraft(secret, initial({ ...board, snapshotId: id }), 1),
    ).rejects.toMatchObject({ code: "BOARD_CHANGED" });
    expect(h.store().drafts.size).toBe(1);
    expect(h.store().boards.size).toBe(2);
  });
  it("does not publish an incomplete snapshot when insertion fails", async () => {
    const h = harness();
    h.fail(sql.insertBoard, new Error("insert failed"));
    await expect(h.api.importBoard(makeBoard())).rejects.toMatchObject({
      code: "BACKEND_UNAVAILABLE",
    });
    expect(h.store().current).toBe(board.snapshotId);
    expect(h.store().boards.size).toBe(1);
    expect(h.calls.some((c) => c.text === sql.publish)).toBe(false);
    expect(h.calls.at(-1)?.text).toBe("ROLLBACK");
  });
  it("publication and an in-flight save cannot both commit against different heads", async () => {
    const h = harness();
    // Prime the dynamic validator import before racing; no database activity here.
    validateBoardImport(makeBoard());
    const results = await Promise.allSettled([
      h.api.importBoard(makeBoard()),
      h.api.saveDraft(secret, initial(board), 0),
    ]);
    // Either the save precedes publication or a conflicting transaction aborts.
    const saved = h.store().drafts.get(secretHash(secret));
    if (results.every((r) => r.status === "fulfilled")) {
      expect(h.store().epoch).toBe(2);
      expect(saved?.snapshot_id).toBe(board.snapshotId);
      await expect(h.api.getDraft(secret)).rejects.toMatchObject({
        code: "BOARD_CHANGED",
      });
    } else {
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      expect(h.store().epoch).toBe(1);
    }
  });
});

describe("import validation", () => {
  it("validates the full artifact and discards old snapshot identifiers", () => {
    expect(validateBoardImport(board)).toEqual(makeBoard());
  });
  it.each([
    (b: ReturnType<typeof makeBoard>) => {
      b.players[0].id = b.players[1].id;
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.players[0].rank = 0;
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.players[0].score = Infinity;
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.players[0].context = null as never;
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.coverage.players++;
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.league.rounds++;
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.league.qb = 2;
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.players[0].name = "x".repeat(33 * 1024);
    },
    (b: ReturnType<typeof makeBoard>) => {
      b.warnings = ["x".repeat(257 * 1024)];
    },
  ])(
    "rejects invalid artifacts before opening a connection",
    async (change) => {
      const b = makeBoard();
      change(b);
      const h = harness();
      await expect(h.api.importBoard(b)).rejects.toMatchObject({
        code: "INVALID_IMPORT",
      });
      expect(h.factory).not.toHaveBeenCalled();
    },
  );
});
