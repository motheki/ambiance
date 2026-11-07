import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve, basename } from "node:path";
import { DuckDBInstance } from "@duckdb/node-api";
export const identifier = (value: string) =>
  '"' + value.replaceAll('"', '""') + '"';
export const literal = (value: string) =>
  "'" + value.replaceAll("'", "''") + "'";
export interface Database {
  run(sql: string): Promise<void>;
  rows(sql: string): Promise<Record<string, unknown>[]>;
  close(): void;
  createStage?(name: string): Promise<void>;
  dropStage?(name: string): Promise<void>;
}
export async function connect(): Promise<Database> {
  const token = process.env.AMBIANCE_MOTHERDUCK_TOKEN;
  if (!token) throw new Error("AMBIANCE_MOTHERDUCK_TOKEN is required");
  // Native API is needed for multi-database staging and DuckDB macros. The app
  // continues to use its certificate-verified PG endpoint for reads.
  process.env.motherduck_token = token;
  const instance = await DuckDBInstance.create("md:my_db", { threads: "2" });
  const connection = await instance.connect();
  return {
    async run(sql) {
      await connection.run(sql);
    },
    async rows(sql) {
      return (await connection.runAndReadAll(sql)).getRowObjectsJson();
    },
    close() {
      connection.closeSync();
      instance.closeSync();
    },
  };
}

/** Offline warehouse for the TypeScript NFLverse pipeline; no MotherDuck extension. */
export async function connectLocal(path: string): Promise<Database> {
  path = resolve(path);
  if (basename(path) !== "my_db.duckdb")
    throw new Error("Local warehouse filename must be my_db.duckdb");
  await mkdir(dirname(path), { recursive: true });
  const instance = await DuckDBInstance.create(path, {
    threads: "2",
    memory_limit: "3GB",
  });
  const connection = await instance.connect();
  const run = async (sql: string) => {
    await connection.run(sql);
  };
  return {
    run,
    async rows(sql) {
      return (await connection.runAndReadAll(sql)).getRowObjectsJson();
    },
    async createStage(name) {
      if (!/^ambiance_build_[a-f0-9]+$/.test(name))
        throw new Error("Invalid stage");
      await run(
        `ATTACH ${literal(resolve(dirname(path), name + ".duckdb"))} AS ${identifier(name)}`,
      );
    },
    async dropStage(name) {
      if (!/^ambiance_build_[a-f0-9]+$/.test(name))
        throw new Error("Invalid stage");
      await run(`DETACH ${identifier(name)}`);
      await rm(resolve(dirname(path), name + ".duckdb"));
    },
    close() {
      connection.closeSync();
      instance.closeSync();
    },
  };
}
