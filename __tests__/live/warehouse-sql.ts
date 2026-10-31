// Opt-in SQL execution proof, not ingestion. All synthetic rows and DDL roll back.
// Refuses any existing football schema; use an empty warehouse before first import.
import assert from "node:assert/strict";
import { Client } from "pg";
import { connectionConfig, type SqlClient } from "../../src/lib/motherduck";
import { DDL, STAGE, ANALYTICS } from "../../src/lib/football/sql";
import { publishBatch } from "../../src/lib/football/ingest";
import { createNflStore } from "../../src/lib/nfl-store";
import { batch } from "../fixtures/football-import";

assert.deepEqual(process.argv.slice(2), [
  "--rollback-only",
  "--confirm-database",
  "my_db",
]);
assert.notEqual(
  process.env.FOOTBALL_IMPORT_ENABLED,
  "true",
  "Disable ingestion first",
);
const config = connectionConfig();
assert.equal(config.database, "my_db");
const client = new Client(config);
const schemasSql = `SELECT schema_name FROM information_schema.schemata WHERE catalog_name='my_db' AND schema_name IN ('football_raw','football_staging','football_analytics') ORDER BY schema_name`;
let transaction = false;
let stage = "connect";
try {
  await client.connect();
  assert.deepEqual(
    (await client.query(schemasSql)).rows,
    [],
    "Football schemas already exist; refusing synthetic writes",
  );
  await client.query("BEGIN TRANSACTION");
  transaction = true;
  for (const [i, sql] of DDL.entries()) {
    stage = `DDL ${i + 1}`;
    await client.query(sql);
  }
  const sqlClient: SqlClient = {
    connect: async () => {},
    end: async () => {},
    async query(sql, values) {
      stage = `publication SQL: ${sql}`;
      return client.query(sql, values);
    },
  };
  stage = "bulk publication";
  await publishBatch(sqlClient, batch(), 0);
  stage = "idempotent re-publication";
  await publishBatch(sqlClient, batch(), 1);
  assert.equal(
    Number(
      (await client.query(`SELECT count(*) AS n FROM ${STAGE}.games`)).rows[0]
        .n,
    ),
    1,
  );
  assert.equal(
    Number(
      (
        await client.query(
          `SELECT value FROM ${ANALYTICS}.player_metrics WHERE category='passing' AND key='passingYards'`,
        )
      ).rows[0].value,
    ),
    200,
  );
  // Read the uncommitted fixture through the real public-store queries. Only the
  // store's nested read-transaction markers are suppressed; COMMIT never reaches PG.
  const readClient: SqlClient = {
    ...sqlClient,
    async query(sql, values) {
      if (sql === "BEGIN TRANSACTION" || sql === "COMMIT") return { rows: [] };
      assert.match(
        sql.trimStart(),
        /^(SELECT|WITH)\b/i,
        "Store attempted a non-read statement",
      );
      return client.query(sql, values);
    },
  };
  const store = createNflStore({ clientFactory: () => readClient });
  stage = "public dataset, search and profile SQL";
  assert.deepEqual(await store.getAvailableSeasons(), [2025]);
  const dataset = await store.getDataset(2025);
  assert.equal(dataset?.games.length, 1);
  const search = await store.searchPlayers({
    query: "test quarterback",
    season: 2025,
    limit: 1,
  });
  assert.equal(search.total, 1);
  assert.equal(search.players[0].passingYards, 200);
  assert.equal(
    (await store.searchPlayers({ query: "%'; --", season: 2025 })).total,
    0,
  );
  const player = await store.getPlayerProfile("1", 2025);
  assert.equal(player?.gameStats.length, 1);
  assert.equal(player?.seasonStats.length, 1);
  assert.equal(
    player?.careerMetrics.find(
      (m) => m.category === "passing" && m.key === "passingYards",
    )?.value,
    200,
  );
  assert.equal((await store.getTeamProfile("21", 2025))?.players.length, 1);
  assert.equal((await store.getGameProfile("401"))?.game.homeScore, 24);
  stage = "shrinking event index reconciliation";
  const empty = batch();
  Object.assign(empty, {
    runId: "empty",
    expected: 0,
    indexIds: [],
    games: [],
    documents: [],
    checkpoint: { ...empty.checkpoint, indexHash: "empty", nextOffset: 0 },
  });
  await publishBatch(sqlClient, empty, 2);
  assert.equal(
    Number(
      (await client.query(`SELECT count(*) AS n FROM ${STAGE}.games`)).rows[0]
        .n,
    ),
    0,
  );
  assert.equal(
    Number(
      (await client.query(`SELECT count(*) AS n FROM ${STAGE}.game_players`))
        .rows[0].n,
    ),
    0,
  );
  assert.equal(
    Number(
      (
        await client.query(
          `SELECT count(*) AS n FROM ${ANALYTICS}.player_metrics`,
        )
      ).rows[0].n,
    ),
    0,
  );
  stage = "rollback";
  await client.query("ROLLBACK");
  transaction = false;
  assert.deepEqual(
    (await client.query(schemasSql)).rows,
    [],
    "Schema rollback verification failed",
  );
  console.log(
    "PASS: MotherDuck DDL, bulk publication, idempotency, search, all profiles and index shrink. All synthetic data/schemas rolled back; no upstream requests.",
  );
} catch (error) {
  console.error(
    `FAIL at ${stage}: ${String(error instanceof Error ? error.message : error).replaceAll(config.password, "[redacted]")}`,
  );
  process.exitCode = 1;
} finally {
  if (transaction) {
    await client.query("ROLLBACK");
    assert.deepEqual(
      (await client.query(schemasSql)).rows,
      [],
      "Rollback verification failed",
    );
    console.log("Rollback confirmed: no football schemas remain.");
  }
  await client.end();
}
