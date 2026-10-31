import { beforeEach, expect, mock, spyOn, test } from "bun:test";
import { environment } from "./environment";
import { deferred, FakePool, pools, result } from "./fake-pool";

// This entire file is run in its own Bun process; never preload this mock.
mock.module("pg", () => ({ Pool: FakePool }));
let api: typeof import("../../src/lib/motherduck");
let sequence = 0;
beforeEach(async () => {
  pools.length = 0;
  // Unique ESM identity resets the module-local warm pool, not the process module registry.
  api = await import(`../../src/lib/motherduck.ts?pool-case=${sequence++}`);
});
const read = (env = environment) =>
  api.createConnection({ environment: env })((client) =>
    client.query("SELECT $1", [1]),
  );
const transact = () =>
  api.createConnection({ environment })((client) =>
    api.atomic(client, () => client.query("SELECT $1", [1])),
  );
async function until(predicate: () => boolean) {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await Bun.sleep(1);
  }
  throw new Error("Expected pool transition did not occur");
}

test("import, factory construction, and invalid configuration never connect", async () => {
  const operation = api.createConnection({ environment: {} });
  expect(pools).toHaveLength(0);
  await expect(operation(async () => null)).rejects.toMatchObject({
    code: "NOT_CONFIGURED",
  });
  expect(pools).toHaveLength(0);
});
test("shares a bounded lazy TLS pool; releases healthy clients and removes listeners", async () => {
  expect(await read()).toEqual(result());
  expect(await read({ ...environment })).toEqual(result());
  expect(pools).toHaveLength(1);
  const pool = pools[0];
  expect(pool.options).toMatchObject({
    max: 3,
    ssl: { rejectUnauthorized: true },
    allowExitOnIdle: true,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    query_timeout: 30000,
  });
  expect(pool.clients).toHaveLength(1);
  expect(pool.clients[0].release.mock.calls).toEqual([[false], [false]]);
  expect(pool.clients[0].query).toHaveBeenCalledWith("SELECT $1", [1]);
  expect(pool.clients[0].listenerCount("error")).toBe(0);
  expect(pool.end).not.toHaveBeenCalled();
});
test("simultaneous cold requests share one pool and at most three exclusive clients", async () => {
  await Promise.all(Array.from({ length: 9 }, () => read()));
  expect(pools).toHaveLength(1);
  expect(pools[0].peak).toBeLessThanOrEqual(3);
  expect(pools[0].checkedOut.size).toBe(0);
});
test("fourth borrower queues; rotation waits for both active and queued old borrowers", async () => {
  await read();
  const old = pools[0],
    gate = deferred();
  old.execute = async () => {
    await gate.promise;
    return result();
  };
  const requests = Array.from({ length: 4 }, () => read());
  await until(() => old.pending.length === 1);
  expect(old.checkedOut.size).toBe(3);
  expect(
    old.clients.every((client) => client.listenerCount("error") === 1),
  ).toBe(true);
  await read({
    ...environment,
    AMBIANCE_MOTHERDUCK_TOKEN: "synthetic-rotated",
  });
  expect(old.end).not.toHaveBeenCalled();
  gate.resolve();
  await Promise.all(requests);
  expect(old.end).toHaveBeenCalledTimes(1);
  expect(old.clients).toHaveLength(0);
  expect(old.checkedOut.size).toBe(0);
  expect(pools[1].end).not.toHaveBeenCalled();
});
test.each([
  { AMBIANCE_MOTHERDUCK_HOST: "pg.eu-central-1-aws.motherduck.com" },
  { AMBIANCE_MOTHERDUCK_DATABASE: "other_db" },
  { AMBIANCE_MOTHERDUCK_TOKEN: "synthetic-rotated" },
])("retires changed configuration: %j", async (change) => {
  await read();
  await read({ ...environment, ...change });
  await read({ ...environment, ...change });
  expect(pools).toHaveLength(2);
  expect(pools[0].end).toHaveBeenCalledTimes(1);
  expect(pools[1].end).not.toHaveBeenCalled();
});
test("transaction owns its checkout until COMMIT finishes", async () => {
  await read();
  const pool = pools[0],
    client = pool.clients[0],
    gate = deferred();
  client.release.mockClear();
  pool.execute = async (_client, text) => {
    if (text === "COMMIT") await gate.promise;
    return result();
  };
  const pending = transact();
  await until(() =>
    client.query.mock.calls.some(([text]) => text === "COMMIT"),
  );
  expect(client.release).not.toHaveBeenCalled();
  gate.resolve();
  await pending;
  expect(client.release.mock.calls).toEqual([[false]]);
});
test("recoverable SQL conflict rolls back before healthy release, without retry", async () => {
  await read();
  const pool = pools[0],
    client = pool.clients[0];
  client.release.mockClear();
  pool.execute = async (_client, text) => {
    if (text.startsWith("SELECT")) throw { code: "40001" };
    return result();
  };
  await expect(transact()).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
  });
  expect(client.query.mock.calls.at(-1)?.[0]).toBe("ROLLBACK");
  expect(client.release.mock.calls).toEqual([[false]]);
  expect(pool.connect).toHaveBeenCalledTimes(2);
});
test.each([
  { code: "ECONNRESET" },
  { code: "EPIPE" },
  { code: "08P01" },
  { code: "57P01" },
  { code: "57014" },
  { severity: "FATAL", code: "28000" },
  new Error("Query read timeout"),
  new Error("private unknown failure"),
])("discards unhealthy socket and sanitizes details: %j", async (error) => {
  await read();
  const pool = pools[0],
    client = pool.clients[0];
  pool.execute = async () => {
    throw error;
  };
  await expect(read()).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
    message: "The backend is unavailable. Please try again.",
  });
  expect(client.release).toHaveBeenLastCalledWith(true);
  expect(pool.clients).toHaveLength(0);
  pool.execute = async () => result();
  await read();
  expect(pool.clients[0]).not.toBe(client);
});
test.each(["BEGIN TRANSACTION", "COMMIT", "ROLLBACK"])(
  "discards failed %s and never retries an uncertain commit",
  async (statement) => {
    await read();
    const pool = pools[0],
      client = pool.clients[0];
    pool.execute = async (_client, text) => {
      if (statement === "ROLLBACK" && text.startsWith("SELECT"))
        throw { code: "40001" };
      if (text === statement) throw new Error("private failure");
      return result();
    };
    await expect(transact()).rejects.toMatchObject({
      code: "BACKEND_UNAVAILABLE",
    });
    expect(client.release).toHaveBeenLastCalledWith(true);
    expect(pool.connect).toHaveBeenCalledTimes(2);
    if (statement === "COMMIT")
      expect(client.query.mock.calls.at(-1)?.[0]).toBe("COMMIT");
  },
);
test("timeout never queues ROLLBACK on the still-running socket", async () => {
  await read();
  const pool = pools[0],
    client = pool.clients[0];
  pool.execute = async (_client, text) => {
    if (text.startsWith("SELECT")) throw new Error("Query read timeout");
    return result();
  };
  await expect(transact()).rejects.toMatchObject({
    code: "BACKEND_UNAVAILABLE",
  });
  expect(client.query.mock.calls.some(([text]) => text === "ROLLBACK")).toBe(
    false,
  );
  expect(client.release).toHaveBeenLastCalledWith(true);
});
test("unclosed transactions are destroyed; end is idempotent", async () => {
  const client = await api.pgClient(api.connectionConfig(environment));
  await client.connect();
  await client.query("BEGIN TRANSACTION");
  const checkout = pools[0].clients[0];
  await client.end();
  await client.end();
  expect(checkout.release.mock.calls).toEqual([[true]]);
});
test("idle and active error events do not log private driver details", async () => {
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    await read();
    const pool = pools[0],
      client = pool.clients[0];
    expect(() =>
      pool.emit("error", new Error("private idle error")),
    ).not.toThrow();
    pool.execute = async (active) => {
      active.emit("error", new Error("private active error"));
      return result();
    };
    await read();
    expect(client.release).toHaveBeenLastCalledWith(true);
    expect(client.listenerCount("error")).toBe(0);
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
test("failed checkout does not strand a lease when its pool retires", async () => {
  await read();
  const pool = pools[0];
  pool.connect.mockRejectedValueOnce(new Error("private checkout timeout"));
  await expect(read()).rejects.toMatchObject({ code: "BACKEND_UNAVAILABLE" });
  await read({ ...environment, AMBIANCE_MOTHERDUCK_DATABASE: "other_db" });
  expect(pool.end).toHaveBeenCalledTimes(1);
});
