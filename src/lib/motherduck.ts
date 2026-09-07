import { createHash, randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { Board, SavedDraft } from "./board-types";
import { DraftValidationError, validate } from "./draft";

/** Node-only implementation shared by the CLI and the server-only facade. */
export const MAX_DRAFT_BYTES = 256 * 1024;
export const SCHEMA = "ambiance";
export type Environment = Record<string, string | undefined>;
export type ErrorCode =
  | "NOT_CONFIGURED"
  | "BACKEND_UNAVAILABLE"
  | "INVALID_SECRET"
  | "INVALID_REVISION"
  | "INVALID_STATE"
  | "BOARD_CHANGED"
  | "BOARD_UNAVAILABLE"
  | "REVISION_CONFLICT"
  | "INVALID_JSON"
  | "PAYLOAD_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INVALID_IMPORT";

export class MotherDuckError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    public readonly status = 400,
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
const conflict = () =>
  new MotherDuckError(
    "REVISION_CONFLICT",
    "Another write conflicted with this save. Reload before saving again.",
    409,
  );
const boardChanged = () =>
  new MotherDuckError(
    "BOARD_CHANGED",
    "The board snapshot changed. Start a new draft with a new capability; existing picks were not overwritten.",
    409,
  );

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

async function pgClient(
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

/** All identifiers are application constants or validated configuration, never request data. */
export function sqlFor(database: string) {
  if (!/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/.test(database)) throw unavailable();
  const schema = `"${database}"."${SCHEMA}"`;
  const boards = `${schema}."board_snapshots"`;
  const head = `${schema}."board_head"`;
  const drafts = `${schema}."drafts"`;
  return {
    migrate: [
      `CREATE SCHEMA IF NOT EXISTS ${schema}`,
      `CREATE TABLE IF NOT EXISTS ${boards} (snapshot_id VARCHAR PRIMARY KEY, board_json VARCHAR NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS ${head} (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), snapshot_id VARCHAR, write_epoch BIGINT NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS ${drafts} (secret_hash VARCHAR PRIMARY KEY CHECK (length(secret_hash) = 64), snapshot_id VARCHAR NOT NULL, state_json VARCHAR NOT NULL, revision BIGINT NOT NULL CHECK (revision > 0))`,
      `INSERT INTO ${head} (singleton, snapshot_id, write_epoch) VALUES (1, NULL, 0) ON CONFLICT DO NOTHING`,
    ],
    current: `SELECT b.snapshot_id, b.board_json FROM ${head} h JOIN ${boards} b ON b.snapshot_id = h.snapshot_id WHERE h.singleton = 1`,
    readDraft: `SELECT d.snapshot_id, d.state_json, d.revision, h.snapshot_id AS current_snapshot_id FROM ${drafts} d LEFT JOIN ${head} h ON h.singleton = 1 WHERE d.secret_hash = $1`,
    // This real row update serializes saves against publication under DuckDB MVCC.
    // A SELECT/EXISTS-only guard would allow write skew across the two tables.
    guard: `UPDATE ${head} SET write_epoch = write_epoch + 1 WHERE singleton = 1 AND snapshot_id = $1 RETURNING snapshot_id`,
    insertDraft: `INSERT INTO ${drafts} (secret_hash, snapshot_id, state_json, revision) SELECT CAST($1 AS VARCHAR), CAST($2 AS VARCHAR), CAST($3 AS VARCHAR), 1 WHERE NOT EXISTS (SELECT 1 FROM ${drafts} WHERE secret_hash = $1) RETURNING revision`,
    updateDraft: `UPDATE ${drafts} SET state_json = $3, revision = revision + 1 WHERE secret_hash = $1 AND snapshot_id = $2 AND revision = $4 RETURNING revision`,
    insertBoard: `INSERT INTO ${boards} (snapshot_id, board_json) VALUES ($1, $2)`,
    publish: `UPDATE ${head} SET snapshot_id = $1, write_epoch = write_epoch + 1 WHERE singleton = 1 RETURNING snapshot_id`,
  };
}

export function secretHash(secret: unknown): string {
  if (typeof secret !== "string" || !/^[0-9a-f]{64}$/.test(secret)) {
    throw new MotherDuckError(
      "INVALID_SECRET",
      "A 256-bit lowercase hex capability is required.",
    );
  }
  return createHash("sha256").update(secret).digest("hex");
}
function isWriteConflict(error: unknown): boolean {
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

export function createMotherDuck(
  options: { environment?: Environment; clientFactory?: ClientFactory } = {},
) {
  async function operation<T>(
    work: (client: SqlClient, sql: ReturnType<typeof sqlFor>) => Promise<T>,
  ): Promise<T> {
    const config = connectionConfig(options.environment);
    let client: SqlClient | undefined;
    try {
      client = await (options.clientFactory ?? pgClient)(config);
      await client.connect();
      return await work(client, sqlFor(config.database));
    } catch (error) {
      if (error instanceof MotherDuckError) throw error;
      // Never expose driver errors, SQL, tokens, hashes, or bound values to callers/logs.
      throw unavailable();
    } finally {
      await client?.end().catch(() => {});
    }
  }
  async function transaction<T>(
    client: SqlClient,
    work: () => Promise<T>,
  ): Promise<T> {
    await client.query("BEGIN TRANSACTION");
    try {
      const result = await work();
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      if (isWriteConflict(error)) throw conflict();
      throw error;
    }
    // No automatic retries: a disconnected COMMIT can have an unknown outcome.
  }
  function decodeBoard(row: Record<string, unknown>): Board {
    const board = JSON.parse(String(row.board_json)) as Board;
    return { ...board, snapshotId: String(row.snapshot_id) };
  }
  function decodeDraft(row: Record<string, unknown>): SavedDraft {
    const revision = Number(row.revision);
    if (!Number.isSafeInteger(revision) || revision < 1) throw unavailable();
    return { state: JSON.parse(String(row.state_json)), revision };
  }
  return {
    async getBoard(): Promise<Board | null> {
      return operation(async (client, sql) => {
        const { rows } = await client.query(sql.current);
        return rows[0] ? decodeBoard(rows[0]) : null;
      });
    },
    async getDraft(secret: unknown): Promise<SavedDraft | null> {
      const hash = secretHash(secret);
      return operation(async (client, sql) => {
        const { rows } = await client.query(sql.readDraft, [hash]);
        if (!rows[0]) return null;
        if (rows[0].snapshot_id !== rows[0].current_snapshot_id)
          throw boardChanged();
        return decodeDraft(rows[0]);
      });
    },
    async saveDraft(
      secret: unknown,
      state: unknown,
      expectedRevision: unknown,
    ): Promise<SavedDraft> {
      const hash = secretHash(secret);
      if (
        typeof expectedRevision !== "number" ||
        !Number.isSafeInteger(expectedRevision) ||
        expectedRevision < 0 ||
        expectedRevision >= Number.MAX_SAFE_INTEGER
      ) {
        throw new MotherDuckError(
          "INVALID_REVISION",
          "Expected revision must be a nonnegative safe integer.",
        );
      }
      let json: string | undefined;
      try {
        json = JSON.stringify(state);
      } catch {
        /* Invalid non-JSON input. */
      }
      if (!json || Buffer.byteLength(json) > MAX_DRAFT_BYTES) {
        throw new MotherDuckError(
          "INVALID_STATE",
          "Draft exceeds the allowed size or is not JSON.",
        );
      }
      return operation((client, sql) =>
        transaction(client, async () => {
          const { rows } = await client.query(sql.current);
          if (!rows[0])
            throw new MotherDuckError(
              "BOARD_UNAVAILABLE",
              "Import a board before saving a draft.",
              503,
            );
          const board = decodeBoard(rows[0]);
          const guarded = await client.query(sql.guard, [board.snapshotId]);
          if (!guarded.rows.length) throw boardChanged();
          const existing = (await client.query(sql.readDraft, [hash])).rows[0];
          if (existing && existing.snapshot_id !== board.snapshotId)
            throw boardChanged();
          let checked;
          try {
            checked = validate(state, board);
          } catch (error) {
            if (error instanceof DraftValidationError)
              throw new MotherDuckError(
                error.code,
                error.message,
                error.code === "BOARD_CHANGED" ? 409 : 400,
              );
            throw error;
          }
          const values = [hash, board.snapshotId, JSON.stringify(checked)];
          const saved =
            expectedRevision === 0
              ? await client.query(sql.insertDraft, values)
              : await client.query(sql.updateDraft, [
                  ...values,
                  expectedRevision,
                ]);
          if (saved.rows.length !== 1) throw conflict();
          const revision = Number(saved.rows[0].revision);
          if (revision !== expectedRevision + 1) throw unavailable();
          return { state: checked, revision };
        }),
      );
    },
    /** Admin-only. The CLI validates the entire artifact before opening a connection. */
    async importBoard(board: Board): Promise<string> {
      // Also validate here so programmatic callers cannot bypass import invariants.
      const { validateBoardImport } = await import("./motherduck-validation");
      const validated = validateBoardImport(board);
      const snapshotId = randomUUID();
      return operation((client, sql) =>
        transaction(client, async () => {
          for (const statement of sql.migrate) await client.query(statement);
          await client.query(sql.insertBoard, [
            snapshotId,
            JSON.stringify(validated),
          ]);
          const published = await client.query(sql.publish, [snapshotId]);
          if (published.rows.length !== 1) throw unavailable();
          return snapshotId;
        }),
      );
    },
  };
}
