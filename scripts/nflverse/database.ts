import { DuckDBInstance } from "@duckdb/node-api";
export const identifier = (value: string) =>
  '"' + value.replaceAll('"', '""') + '"';
export const literal = (value: string) =>
  "'" + value.replaceAll("'", "''") + "'";
export interface Database {
  run(sql: string): Promise<void>;
  rows(sql: string): Promise<Record<string, unknown>[]>;
  close(): void;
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
