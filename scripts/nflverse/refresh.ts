import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  CORE,
  discover,
  fingerprint,
  variant,
  type Asset,
  type Inventory,
} from "./catalog";
import { identifier as id, literal as q, type Database } from "./database";
import { buildModel, modelSource } from "./model";

export class SourceInventoryChangedError extends Error {
  constructor() {
    super(
      "Source inventory changed during refresh; rerun with a fresh inventory",
    );
    this.name = "SourceInventoryChangedError";
  }
}

/** Only retry source drift, which is detected before publication. */
export async function withStableInventory<T>(
  inventory: Inventory,
  rebuild: (inventory: Inventory) => Promise<T>,
  rediscover = discover,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await rebuild(inventory);
    } catch (error) {
      if (!(error instanceof SourceInventoryChangedError) || attempt >= 3)
        throw error;
      console.warn(
        `NFLverse changed during import; rebuilding with fresh sources (attempt ${attempt + 1}/3)`,
      );
      inventory = await rediscover();
    }
  }
}

export const SCHEMAS = [
  "football_raw",
  "football_staging",
  "football_analytics",
  "nflverse_raw",
  "nflverse_meta",
];
interface Table {
  schema_name: string;
  table_name: string;
  rows: number;
}
interface Receipt {
  publication: string;
  status: "passed";
  source_retrieved_at: string;
  raw_table_fingerprints: Record<string, string>;
  tables: Table[];
  checks: Record<string, number>;
  assets: number;
  raw_rows: number;
}
export async function currentPublication(
  db: Database,
): Promise<Receipt | undefined> {
  const [exists] = await db.rows(
    "SELECT count(*) AS n FROM duckdb_tables() WHERE database_name='my_db' AND schema_name='nflverse_meta' AND table_name='publications'",
  );
  if (!Number(exists.n)) return undefined;
  const rows = await db.rows(
    "SELECT publication,validation FROM my_db.nflverse_meta.publications",
  );
  if (rows.length !== 1) throw new Error("Expected one current publication");
  const receipt =
    typeof rows[0].validation === "string"
      ? JSON.parse(rows[0].validation)
      : rows[0].validation;
  if (
    !receipt ||
    receipt.publication !== rows[0].publication ||
    receipt.status !== "passed"
  )
    throw new Error("Invalid published receipt");
  return receipt as Receipt;
}
export function groupFingerprint(assets: Asset[]) {
  return fingerprint({
    format: 3,
    assets: assets
      .map((a) => [a.id, a.version])
      .sort((a, b) => a[0].localeCompare(b[0])),
  });
}
export function publicationFence(
  expected: Receipt | undefined,
  current: Receipt | undefined,
  retrievedAt: string,
) {
  if (expected?.publication !== current?.publication)
    throw new Error("Publication changed during refresh");
  if (
    current &&
    (!Number.isFinite(Date.parse(current.source_retrieved_at)) ||
      Date.parse(current.source_retrieved_at) > Date.parse(retrievedAt))
  )
    throw new Error("Refusing to replace newer source data");
}
const ref = (
  database: string,
  table: Pick<Table, "schema_name" | "table_name">,
) => [database, table.schema_name, table.table_name].map(id).join(".");
export async function publish(
  db: Database,
  stage: string,
  receipt: Receipt,
  previous: Receipt | undefined,
) {
  await db.run("BEGIN TRANSACTION");
  let committing = false;
  try {
    publicationFence(
      previous,
      await currentPublication(db),
      receipt.source_retrieved_at,
    );
    for (const schema of SCHEMAS)
      await db.run(`CREATE SCHEMA IF NOT EXISTS my_db.${id(schema)}`);
    for (const table of receipt.tables) {
      await db.run(
        `CREATE OR REPLACE TABLE ${ref("my_db", table)} AS SELECT * FROM ${ref(stage, table)}`,
      );
      const [result] = await db.rows(
        `SELECT count(*) AS n FROM ${ref("my_db", table)}`,
      );
      if (Number(result.n) !== table.rows)
        throw new Error(`Publication row count mismatch: ${table.table_name}`);
    }
    await db.run(
      `CREATE OR REPLACE TABLE my_db.nflverse_meta.publications AS SELECT * FROM ${id(stage)}.nflverse_meta.publications`,
    );
    committing = true;
    await db.run("COMMIT");
  } catch (error) {
    if (committing)
      throw new Error(
        `COMMIT outcome unknown. Inspect publication ${receipt.publication} and staging database ${stage} before retrying.`,
        { cause: error },
      );
    await db.run("ROLLBACK").catch(() => {});
    throw error;
  }
}
async function landRaw(
  db: Database,
  inventory: Inventory,
  previous: Receipt | undefined,
  retrievedAt: string,
) {
  await db.run("CREATE SCHEMA nflverse_raw; CREATE SCHEMA nflverse_meta");
  await db.run(
    "CREATE TABLE nflverse_meta.assets(asset_id VARCHAR PRIMARY KEY, repository VARCHAR, family VARCHAR, variant VARCHAR, rows BIGINT, license JSON, source_url VARCHAR, retrieved_at TIMESTAMPTZ, record JSON)",
  );
  await db.run(
    "CREATE TABLE nflverse_meta.files(path VARCHAR PRIMARY KEY, asset_id VARCHAR, rows BIGINT, bytes BIGINT, sha256 VARCHAR)",
  );
  await db.run(
    "CREATE TABLE nflverse_meta.metadata_files(path VARCHAR PRIMARY KEY, sha256 VARCHAR, content VARCHAR)",
  );
  const manifest = JSON.stringify(inventory);
  await db.run(
    `INSERT INTO nflverse_meta.metadata_files VALUES ('source-inventory.json',${q(fingerprint(inventory))},${q(manifest)})`,
  );
  const groups = Map.groupBy(inventory.assets, variant);
  const fingerprints: Record<string, string> = {};
  for (const [table, assets] of groups) {
    fingerprints[table] = groupFingerprint(assets);
    const previousTable = previous?.tables.find(
      (t) => t.schema_name === "nflverse_raw" && t.table_name === table,
    );
    let reuse =
      previous?.raw_table_fingerprints?.[table] === fingerprints[table] &&
      previousTable !== undefined;
    if (reuse) {
      const [exists] = await db.rows(
        `SELECT count(*) AS n FROM duckdb_tables() WHERE database_name='my_db' AND schema_name='nflverse_raw' AND table_name=${q(table)}`,
      );
      const [count] = Number(exists.n)
        ? await db.rows(
            `SELECT count(*) AS n FROM my_db.nflverse_raw.${id(table)}`,
          )
        : [{ n: -1 }];
      reuse = Number(count.n) === previousTable!.rows;
    }
    if (reuse) {
      await db.run(
        `CREATE TABLE nflverse_raw.${id(table)} AS SELECT * FROM my_db.nflverse_raw.${id(table)}`,
      );
      await db.run(
        `INSERT INTO nflverse_meta.assets SELECT * FROM my_db.nflverse_meta.assets WHERE variant=${q(table)}`,
      );
      await db.run(
        `INSERT INTO nflverse_meta.files SELECT f.* FROM my_db.nflverse_meta.files f JOIN my_db.nflverse_meta.assets a USING(asset_id) WHERE a.variant=${q(table)}`,
      );
    } else {
      for (const asset of assets) {
        await db.run(
          `INSERT INTO nflverse_meta.assets VALUES (${q(asset.id)},${q(asset.repository)},${q(asset.family)},${q(table)},0,${q(JSON.stringify(asset.license))},${q(asset.url)},${q(retrievedAt)},${q(JSON.stringify({ ...asset, seasons: [...asset.name.matchAll(/(?:19|20)\d{2}/g)].map((m) => Number(m[0])) }))})`,
        );
        await db.run(
          `INSERT INTO nflverse_meta.files VALUES (${q(asset.url)},${q(asset.id)},0,NULL,NULL)`,
        );
      }
      const readers: string[] = [];
      for (const extension of ["parquet", "csv"]) {
        const urls = assets
          .filter((a) => a.name.endsWith(`.${extension}`))
          .map((a) => q(a.url));
        if (urls.length)
          readers.push(
            `SELECT * FROM ${extension === "parquet" ? "read_parquet" : "read_csv"}([${urls.join(",")}], union_by_name=true, filename=true${extension === "parquet" ? ", hive_partitioning=false" : ", header=true, sample_size=-1"})`,
          );
      }
      await db.run(
        `CREATE TABLE nflverse_raw.${id(table)} AS SELECT p.* EXCLUDE(filename), f.asset_id AS _asset_id, f.path AS _source_path FROM (${readers.join(" UNION ALL BY NAME ")}) p LEFT JOIN nflverse_meta.files f ON p.filename=f.path`,
      );
      const [unmatched] = await db.rows(
        `SELECT count(*) AS n FROM nflverse_raw.${id(table)} WHERE _asset_id IS NULL`,
      );
      if (Number(unmatched.n))
        throw new Error(`Unmatched source paths: ${table}`);
      await db.run(
        `UPDATE nflverse_meta.assets a SET rows=(SELECT count(*) FROM nflverse_raw.${id(table)} r WHERE r._asset_id=a.asset_id) WHERE variant=${q(table)}`,
      );
      await db.run(
        `UPDATE nflverse_meta.files f SET rows=a.rows FROM nflverse_meta.assets a WHERE a.asset_id=f.asset_id AND a.variant=${q(table)}`,
      );
    }
    const [counts] = await db.rows(
      `SELECT (SELECT count(*) FROM nflverse_raw.${id(table)})-(SELECT sum(rows) FROM nflverse_meta.assets WHERE variant=${q(table)}) AS failures`,
    );
    if (Number(counts.failures) !== 0)
      throw new Error(`Raw counts do not reconcile: ${table}`);
    console.log(`${reuse ? "Reused" : "Imported"} ${table}`);
  }
  const actual = (
    await db.rows("SELECT asset_id FROM nflverse_meta.assets ORDER BY asset_id")
  )
    .map((row) => String(row.asset_id))
    .sort();
  if (
    JSON.stringify(actual) !==
    JSON.stringify(inventory.assets.map((a) => a.id).sort())
  )
    throw new Error("Materialized asset inventory mismatch");
  // The compiled SQL pins canonical variants. Inventory changes must fail closed.
  for (const family of CORE) {
    const [result] = await db.rows(
      `SELECT count(DISTINCT variant) AS n FROM nflverse_meta.assets WHERE repository='nflverse-data' AND family=${q(family)}${["stats_player", "stats_team"].includes(family) ? " AND contains(variant,'_week_')" : ""}`,
    );
    if (Number(result.n) !== 1)
      throw new Error(`Canonical input changed: ${family}`);
  }
  return fingerprints;
}
export async function refresh(
  db: Database,
  inventory: Inventory,
  apply: boolean,
  rediscover = discover,
) {
  const previous = await currentPublication(db);
  if (!previous) {
    const [owned] = await db.rows(
      `SELECT count(*) AS n FROM duckdb_tables() WHERE database_name='my_db' AND schema_name IN (${SCHEMAS.map(q).join(",")})`,
    );
    if (Number(owned.n))
      throw new Error(
        "Existing tables have no publication receipt; refusing to take ownership",
      );
  }
  const stage = `ambiance_build_${randomUUID().replaceAll("-", "")}`;
  const retrievedAt = new Date().toISOString();
  const sources = await Promise.all(
    ["before", "season", "after", "validate", "validate-season"].map(
      modelSource,
    ),
  );
  sources.push(
    await readFile(
      new URL("../../src/lib/football/sql.ts", import.meta.url),
      "utf8",
    ),
  );
  const publication = fingerprint([inventory, sources, stage]).slice(0, 24);
  let retain = false;
  if (db.createStage) await db.createStage(stage);
  else await db.run(`CREATE DATABASE ${id(stage)}`);
  try {
    await db.run(`USE ${id(stage)}`);
    const fingerprints = await landRaw(db, inventory, previous, retrievedAt);
    const checks = await buildModel(db, stage, publication);
    const tables: Table[] = [];
    for (const row of await db.rows(
      `SELECT schema_name,table_name FROM duckdb_tables() WHERE database_name=${q(stage)} AND schema_name IN (${SCHEMAS.map(q).join(",")}) ORDER BY schema_name,table_name`,
    )) {
      const table = {
        schema_name: String(row.schema_name),
        table_name: String(row.table_name),
      };
      const [count] = await db.rows(
        `SELECT count(*) AS n FROM ${ref(stage, table)}`,
      );
      tables.push({ ...table, rows: Number(count.n) });
    }
    if (fingerprint(await rediscover()) !== fingerprint(inventory))
      throw new SourceInventoryChangedError();
    const receipt: Receipt = {
      publication,
      status: "passed",
      source_retrieved_at: retrievedAt,
      raw_table_fingerprints: fingerprints,
      tables,
      checks,
      assets: inventory.assets.length,
      raw_rows: tables
        .filter((t) => t.schema_name === "nflverse_raw")
        .reduce((n, t) => n + t.rows, 0),
    };
    await db.run(
      "CREATE TABLE nflverse_meta.publications(publication VARCHAR,manifest_sha256 VARCHAR,validation JSON)",
    );
    await db.run(
      `INSERT INTO nflverse_meta.publications VALUES (${q(publication)},${q(fingerprint(inventory))},${q(JSON.stringify(receipt))})`,
    );
    if (apply) {
      try {
        await publish(db, stage, receipt, previous);
      } catch (error) {
        retain =
          error instanceof Error &&
          error.message.startsWith("COMMIT outcome unknown");
        throw error;
      }
    }
    return { ...receipt, published: apply };
  } finally {
    if (!retain) {
      await db.run("USE my_db");
      if (db.dropStage) await db.dropStage(stage);
      else await db.run(`DROP DATABASE ${id(stage)}`);
    }
  }
}
