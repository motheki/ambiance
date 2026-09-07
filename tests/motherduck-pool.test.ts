import { EventEmitter } from "node:events";
import { beforeEach, expect, it, vi } from "vitest";
import type { PoolConfig } from "pg";
import { makeBoard } from "./fixtures/board";
import { initial } from "../src/lib/draft";

const pg = vi.hoisted(() => ({ Pool: vi.fn() }));
vi.mock("pg", () => ({ Pool: pg.Pool }));
const environment = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "test_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "synthetic-pool-token",
};
const board = { ...makeBoard(), snapshotId: "snapshot-1" };
const secret = "a".repeat(64);
type Result = { rows: Record<string, unknown>[] };
function result(text: string): Result {
  if (text.startsWith("SELECT b.snapshot_id"))
    return {
      rows: [
        { snapshot_id: board.snapshotId, board_json: JSON.stringify(board) },
      ],
    };
  if (text.includes("RETURNING snapshot_id"))
    return { rows: [{ snapshot_id: board.snapshotId }] };
  if (text.includes("RETURNING revision")) return { rows: [{ revision: "1" }] };
  return { rows: [] };
}
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
class FakeClient extends EventEmitter {
  query = vi.fn(async (text: string): Promise<Result> =>
    this.pool.execute(this, text),
  );
  release = vi.fn((destroy?: boolean) => this.pool.release(this, destroy));
  end = vi.fn();
  constructor(readonly pool: FakePool) {
    super();
  }
}
/** No sockets: model checkout ownership, queueing and retirement deterministically. */
class FakePool extends EventEmitter {
  clients: FakeClient[] = [];
  idle: FakeClient[] = [];
  checkedOut = new Set<FakeClient>();
  pending: ((client: FakeClient) => void)[] = [];
  peak = 0;
  execute = async (_client: FakeClient, text: string): Promise<Result> =>
    result(text);
  connect = vi.fn(async (): Promise<FakeClient> => {
    if (!this.idle.length && this.clients.length >= (this.options.max ?? 3)) {
      return new Promise((resolve) => {
        this.pending.push(resolve);
      });
    }
    return this.checkout();
  });
  end = vi.fn(async () => {});
  constructor(readonly options: PoolConfig) {
    super();
  }
  checkout() {
    const client = this.idle.pop() ?? new FakeClient(this);
    if (!this.clients.includes(client)) this.clients.push(client);
    this.checkedOut.add(client);
    this.peak = Math.max(this.peak, this.checkedOut.size);
    return client;
  }
  release(client: FakeClient, destroy?: boolean) {
    if (!this.checkedOut.delete(client))
      throw new Error("Client released twice");
    if (destroy)
      this.clients = this.clients.filter((value) => value !== client);
    else this.idle.push(client);
    const next = this.pending.shift();
    if (next) next(this.checkout());
  }
}
let pools: FakePool[];
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  pools = [];
  pg.Pool.mockImplementation(function (options: PoolConfig) {
    const pool = new FakePool(options);
    pools.push(pool);
    return pool;
  });
});
async function backend(env = environment) {
  const { createMotherDuck } = await import("../src/lib/motherduck");
  return createMotherDuck({ environment: env });
}

it("does not create a pool or connect on import, construction, or invalid capability", async () => {
  const api = await backend();
  expect(pg.Pool).not.toHaveBeenCalled();
  await expect(api.getDraft("bad")).rejects.toMatchObject({
    code: "INVALID_SECRET",
  });
  expect(pg.Pool).not.toHaveBeenCalled();
});
it("shares a lazy TLS pool across backend instances and releases healthy clients for reuse", async () => {
  const api = await backend();
  const other = await backend({ ...environment });
  expect(await api.getBoard()).toEqual(board);
  expect(await other.getBoard()).toEqual(board);
  expect(pg.Pool).toHaveBeenCalledOnce();
  const pool = pools[0];
  expect(pool.options).toMatchObject({
    host: environment.AMBIANCE_MOTHERDUCK_HOST,
    database: environment.AMBIANCE_MOTHERDUCK_DATABASE,
    password: environment.AMBIANCE_MOTHERDUCK_TOKEN,
    ssl: { rejectUnauthorized: true },
    max: 3,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    query_timeout: 30000,
    allowExitOnIdle: true,
  });
  expect(pool.connect).toHaveBeenCalledTimes(2);
  expect(pool.clients).toHaveLength(1);
  expect(pool.clients[0].release.mock.calls).toEqual([[false], [false]]);
  expect(pool.clients[0].listenerCount("error")).toBe(0);
  expect(pool.clients[0].end).not.toHaveBeenCalled();
  expect(pool.end).not.toHaveBeenCalled();
});
it("caps concurrent checkouts at three and never shares a checked-out client", async () => {
  const api = await backend();
  await api.getBoard();
  const pool = pools[0];
  const gate = deferred();
  pool.execute = async (_client, text) => {
    await gate.promise;
    return result(text);
  };
  const requests = Array.from({ length: 4 }, () => api.getBoard());
  await vi.waitFor(() => expect(pool.pending).toHaveLength(1));
  expect(pool.checkedOut.size).toBe(3);
  expect(
    pool.clients.every((client) => client.listenerCount("error") === 1),
  ).toBe(true);
  gate.resolve();
  await Promise.all(requests);
  expect(pool.peak).toBe(3);
  expect(pool.checkedOut.size).toBe(0);
  expect(pg.Pool).toHaveBeenCalledOnce();
});
it("simultaneous cold requests create one pool, not one per dynamic import waiter", async () => {
  const api = await backend();
  await Promise.all(Array.from({ length: 6 }, () => api.getBoard()));
  expect(pg.Pool).toHaveBeenCalledOnce();
  expect(pools[0].peak).toBeLessThanOrEqual(3);
});
it.each([
  { AMBIANCE_MOTHERDUCK_HOST: "pg.eu-central-1-aws.motherduck.com" },
  { AMBIANCE_MOTHERDUCK_DATABASE: "other_db" },
  { AMBIANCE_MOTHERDUCK_TOKEN: "synthetic-rotated-token" },
])("retires stale configuration instead of reusing it: %j", async (change) => {
  const env = { ...environment };
  const api = await backend(env);
  await api.getBoard();
  Object.assign(env, change);
  await api.getBoard();
  await api.getBoard();
  expect(pg.Pool).toHaveBeenCalledTimes(2);
  expect(pools[0].end).toHaveBeenCalledOnce();
  expect(pools[1].end).not.toHaveBeenCalled();
  expect(pools[1].options).toMatchObject({
    host: env.AMBIANCE_MOTHERDUCK_HOST,
    database: env.AMBIANCE_MOTHERDUCK_DATABASE,
    password: env.AMBIANCE_MOTHERDUCK_TOKEN,
  });
});
it("rotation waits for old active AND queued borrowers, then drains exactly once", async () => {
  const api = await backend();
  await api.getBoard();
  const old = pools[0];
  const gate = deferred();
  old.execute = async (_client, text) => {
    await gate.promise;
    return result(text);
  };
  const oldRequests = Array.from({ length: 4 }, () => api.getBoard());
  await vi.waitFor(() => expect(old.pending).toHaveLength(1));
  const replacement = await backend({
    ...environment,
    AMBIANCE_MOTHERDUCK_DATABASE: "new_db",
  });
  await replacement.getBoard();
  expect(old.end).not.toHaveBeenCalled();
  expect(pools[1].connect).toHaveBeenCalledOnce();
  gate.resolve();
  await Promise.all(oldRequests);
  expect(old.end).toHaveBeenCalledOnce();
  expect(old.clients).toHaveLength(0);
  expect(old.checkedOut.size).toBe(0);
});
it("keeps the checkout for the whole transaction and releases only after COMMIT", async () => {
  const api = await backend();
  await api.getBoard();
  const pool = pools[0];
  const client = pool.clients[0];
  client.release.mockClear();
  client.query.mockClear();
  const gate = deferred();
  pool.execute = async (_client, text) => {
    if (text === "COMMIT") await gate.promise;
    return result(text);
  };
  const saving = api.saveDraft(secret, initial(board), 0);
  await vi.waitFor(() =>
    expect(client.query).toHaveBeenCalledWith("COMMIT", undefined),
  );
  expect(client.release).not.toHaveBeenCalled();
  gate.resolve();
  expect(await saving).toEqual({ state: initial(board), revision: 1 });
  expect(client.release).toHaveBeenCalledExactlyOnceWith(false);
  expect(client.query.mock.calls[0][0]).toBe("BEGIN TRANSACTION");
});
it("rolls back a recoverable SQL conflict before returning a healthy client", async () => {
  const api = await backend();
  await api.getBoard();
  const pool = pools[0];
  const client = pool.clients[0];
  client.release.mockClear();
  pool.execute = async (_client, text) => {
    if (text.includes("RETURNING revision"))
      throw { code: "40001", message: "Conflict on update!" };
    return result(text);
  };
  await expect(api.saveDraft(secret, initial(board), 0)).rejects.toMatchObject({
    code: "REVISION_CONFLICT",
  });
  expect(client.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
  expect(client.release).toHaveBeenCalledExactlyOnceWith(false);
});
it.each([
  { code: "ECONNRESET", message: "socket reset" },
  { code: "EPIPE", message: "broken pipe" },
  { code: "08P01", message: "invalid message" },
  { code: "57P01", message: "server stopped" },
  { code: "57014", message: "query cancelled" },
  { severity: "FATAL", code: "28000", message: "authentication failed" },
  new Error("Query read timeout"),
  new Error("unknown transport failure"),
])(
  "destroys unhealthy clients without exposing driver details: %j",
  async (error) => {
    const api = await backend();
    await api.getBoard();
    const pool = pools[0];
    const client = pool.clients[0];
    client.release.mockClear();
    pool.execute = async () => {
      throw error;
    };
    await expect(api.getBoard()).rejects.toMatchObject({
      code: "BACKEND_UNAVAILABLE",
      message: "The backend is unavailable. Please try again.",
    });
    expect(client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(pool.clients).toHaveLength(0);
    pool.execute = async (_client, text) => result(text);
    expect(await api.getBoard()).toEqual(board);
    expect(pool.clients[0]).not.toBe(client);
  },
);
it.each(["BEGIN TRANSACTION", "COMMIT", "ROLLBACK"])(
  "discards a failed %s rather than returning uncertain transaction state",
  async (statement) => {
    const api = await backend();
    await api.getBoard();
    const pool = pools[0];
    const client = pool.clients[0];
    client.release.mockClear();
    pool.execute = async (_client, text) => {
      if (statement === "ROLLBACK" && text.includes("RETURNING revision"))
        throw { code: "40001", message: "Conflict on update!" };
      if (text === statement) throw new Error("private driver detail");
      return result(text);
    };
    await expect(
      api.saveDraft(secret, initial(board), 0),
    ).rejects.toBeDefined();
    expect(client.release).toHaveBeenCalledExactlyOnceWith(true);
    expect(pool.connect).toHaveBeenCalledTimes(2); // No retry, including uncertain COMMIT.
    if (statement === "COMMIT")
      expect(client.query.mock.calls.at(-1)?.[0]).toBe("COMMIT");
  },
);
it("does not queue ROLLBACK behind a timed-out query still running server-side", async () => {
  const api = await backend();
  await api.getBoard();
  const pool = pools[0];
  const client = pool.clients[0];
  pool.execute = async (_client, text) => {
    if (text.includes("RETURNING revision"))
      throw new Error("Query read timeout");
    return result(text);
  };
  await expect(api.saveDraft(secret, initial(board), 0)).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
  });
  expect(client.query.mock.calls.some(([text]) => text === "ROLLBACK")).toBe(
    false,
  );
  expect(client.release).toHaveBeenLastCalledWith(true);
});
it("handles idle and checked-out error events without logging secrets", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const api = await backend();
    await api.getBoard();
    const pool = pools[0];
    expect(() =>
      pool.emit("error", new Error("private idle error")),
    ).not.toThrow();
    const client = pool.clients[0];
    pool.execute = async (active, text) => {
      active.emit("error", new Error("private socket error"));
      return result(text);
    };
    await api.getBoard();
    expect(client.release).toHaveBeenLastCalledWith(true);
    expect(client.listenerCount("error")).toBe(0);
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
it("a checkout failure leaves no lease that prevents later retirement", async () => {
  const api = await backend();
  await api.getBoard();
  const pool = pools[0];
  pool.connect.mockRejectedValueOnce(
    new Error("timeout exceeded when trying to connect"),
  );
  await expect(api.getBoard()).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
  });
  const other = await backend({
    ...environment,
    AMBIANCE_MOTHERDUCK_DATABASE: "new_db",
  });
  await other.getBoard();
  expect(pool.end).toHaveBeenCalledOnce();
});
