/** Node-only connection boundary shared by ingestion and the server facade. No connection on import. */
import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
export type Environment = Record<string, string | undefined>;
export class MotherDuckError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 503,
  ) {
    super(message);
    this.name = "MotherDuckError";
  }
}
const unavailable = () =>
  new MotherDuckError(
    "BACKEND_UNAVAILABLE",
    "The backend is unavailable. Please try again.",
    503,
  );

function reportBackendFailure(error: unknown): void {
  // Inspect driver text only to select an allowlisted diagnostic. Never log the
  // error itself: messages, details, and stacks can contain tokens or query data.
  const trialExpired =
    error instanceof Error &&
    /your motherduck trial has ended/i.test(error.message);
  console.error("[motherduck] Backend operation failed", {
    reason: trialExpired ? "TRIAL_EXPIRED" : "BACKEND_UNAVAILABLE",
  });
}
export function connectionConfig(env: Environment = process.env) {
  const host = env.AMBIANCE_MOTHERDUCK_HOST;
  const database = env.AMBIANCE_MOTHERDUCK_DATABASE;
  const password = env.AMBIANCE_MOTHERDUCK_TOKEN;
  // Do not let inherited PG* variables select a different destination for the token.
  if (
    !host ||
    !/^pg\.[a-z0-9-]+-aws\.motherduck\.com$/.test(host) ||
    !database ||
    !/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(database) ||
    !password
  ) {
    throw new MotherDuckError(
      "NOT_CONFIGURED",
      "Configure the server-side MotherDuck token, regional host, and database.",
      503,
    );
  }
  return {
    host,
    database,
    password,
    port: 5432,
    user: "postgres",
    ssl: { rejectUnauthorized: true as const },
    options: "--attach_mode=single",
    application_name: "ambiance",
    connectionTimeoutMillis: 10_000,
    query_timeout: 30_000,
  };
}
export function isConfigured(env: Environment = process.env): boolean {
  try {
    connectionConfig(env);
    return true;
  } catch {
    return false;
  }
}

export interface SqlClient {
  connect(): Promise<unknown>;
  query(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
  end(): Promise<void>;
}
export type ClientFactory = (
  config: ReturnType<typeof connectionConfig>,
) => Promise<SqlClient> | SqlClient;
type WarmPool = {
  fingerprint: string;
  pool: Pool;
  borrowers: number;
  retired: boolean;
};
// Lazy: importing this module (including during a build) opens no connections.
// Keep one current configuration, not an unbounded map retaining old credentials.
let warmPool: WarmPool | undefined;

function drainRetiredPool(entry: WarmPool): void {
  // Include queued checkouts in borrowers: pg.Pool.end() must not strand them.
  if (entry.retired && entry.borrowers === 0) {
    void entry.pool.end().catch(() => {});
  }
}

async function borrowPool(config: ReturnType<typeof connectionConfig>) {
  const { Pool } = await import("pg");
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(config))
    .digest("hex");
  // No await between checking the key and reserving a checkout, so concurrent
  // first requests share a single pool even while the pg import is resolving.
  if (!warmPool || warmPool.fingerprint !== fingerprint) {
    const pool = new Pool({
      ...config,
      max: 3,
      idleTimeoutMillis: 30_000,
      // The admin CLI can exit after releasing its client without waiting 30s.
      allowExitOnIdle: true,
    });
    // pg removes failed idle clients itself. Never log raw driver errors.
    pool.on("error", () => {});
    const previous = warmPool;
    warmPool = { fingerprint, pool, borrowers: 0, retired: false };
    if (previous) {
      previous.retired = true;
      drainRetiredPool(previous);
    }
  }
  warmPool.borrowers++;
  return warmPool;
}

function unsafeConnection(error: unknown): boolean {
  if (!error || typeof error !== "object") return true;
  const { code, message, severity } = error as {
    code?: string;
    message?: string;
    severity?: string;
  };
  if (
    severity === "FATAL" ||
    severity === "PANIC" ||
    /^(08|57)/.test(code ?? "") ||
    /(?:timeout|timed out|connection|socket|protocol|ECONN|EPIPE)/i.test(
      message ?? "",
    )
  )
    return true;
  if (isWriteConflict(error)) return false;
  // Known SQL errors can be rolled back and reused. Unknown driver failures are
  // conservatively discarded; never infer that a connection is healthy by default.
  return !/^[0-9][0-9A-Z]{4}$/.test(code ?? "");
}

export async function pgClient(
  config: ReturnType<typeof connectionConfig>,
): Promise<SqlClient> {
  let entry: WarmPool | undefined;
  let client: PoolClient | undefined;
  let discard = false;
  let transactionOpen = false;
  const onError = () => {
    discard = true;
  };
  // Adapt a single exclusive checkout to the injected client's connect/end
  // contract. Test clientFactory implementations retain their original lifecycle.
  return {
    async connect() {
      entry = await borrowPool(config);
      client = await entry.pool.connect();
      client.on("error", onError);
    },
    async query(text, values) {
      if (!client || discard) throw unavailable();
      try {
        const result = await client.query(text, values);
        if (text === "BEGIN TRANSACTION") transactionOpen = true;
        if (text === "COMMIT" || text === "ROLLBACK") transactionOpen = false;
        return result;
      } catch (error) {
        // A timed-out query can still be running server-side. Do not queue a
        // rollback on that socket or return it to the pool. A failed COMMIT can
        // have an unknown outcome even if a later ROLLBACK would succeed.
        discard ||=
          text === "BEGIN TRANSACTION" ||
          text === "COMMIT" ||
          text === "ROLLBACK" ||
          unsafeConnection(error);
        throw error;
      }
    },
    async end() {
      const borrowed = entry;
      entry = undefined;
      try {
        if (client) {
          client.removeListener("error", onError);
          client.release(discard || transactionOpen || borrowed?.retired);
          client = undefined;
        }
      } finally {
        if (borrowed) {
          borrowed.borrowers--;
          drainRetiredPool(borrowed);
        }
      }
    },
  };
}

export function isWriteConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: string; message?: string };
  // PG-wire SQLSTATE mappings can differ; DuckDB also reports transaction conflicts in text.
  return (
    code === "40001" ||
    code === "40P01" ||
    code === "23505" ||
    /(?:transaction conflict|conflict on (?:update|tuple)|conflict on writing|write-write conflict|duplicate key)/i.test(
      message ?? "",
    )
  );
}

export function createConnection(
  options: { environment?: Environment; clientFactory?: ClientFactory } = {},
) {
  return async function operation<T>(
    work: (client: SqlClient, database: string) => Promise<T>,
  ): Promise<T> {
    const config = connectionConfig(options.environment);
    let client: SqlClient | undefined;
    try {
      client = await (options.clientFactory ?? pgClient)(config);
      await client.connect();
      return await work(client, config.database);
    } catch (error) {
      if (error instanceof MotherDuckError) throw error;
      reportBackendFailure(error);
      throw unavailable();
    } finally {
      await client?.end().catch(() => {});
    }
  };
}
/** No retry after COMMIT: a lost response has an unknown outcome. */
export async function atomic<T>(
  client: SqlClient,
  work: () => Promise<T>,
): Promise<T> {
  await client.query("BEGIN TRANSACTION");
  let committing = false;
  try {
    const result = await work();
    committing = true;
    await client.query("COMMIT");
    return result;
  } catch (error) {
    if (!committing) await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
}
