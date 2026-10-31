import { expect, test } from "bun:test";
import { atomic, createConnection } from "../../src/lib/motherduck";
import { publishBatch } from "../../src/lib/football/ingest";
import {
  DDL,
  MODELS,
  ADDITIVE_KEYS,
  VALIDATE_SQL,
} from "../../src/lib/football/sql";
import { batch, fake } from "../fixtures/football-import";
test("all bulk stages and checkpoint commit together", async () => {
  const f = fake();
  await atomic(f.client, () => publishBatch(f.client, batch(), 0));
  expect(f.statements[0].sql).toBe("BEGIN TRANSACTION");
  expect(f.statements.at(-1)?.sql).toBe("COMMIT");
  expect(
    f.statements.find((s) =>
      s.sql.includes('INSERT INTO "my_db"."football_raw".documents'),
    )?.sql,
  ).toContain("json_each");
  expect(f.statements.some((s) => s.sql.includes('"my_db"."nfl"'))).toBe(false);
});
test("each stage failure rolls back, never retries or publishes checkpoint separately", async () => {
  for (const fragment of [
    'football_raw".documents',
    'football_staging".games SELECT',
    'INSERT INTO "my_db"."football_analytics".players',
    'football_staging".checkpoints (',
    VALIDATE_SQL,
  ]) {
    const f = fake((sql) => sql.includes(fragment));
    await expect(
      atomic(f.client, () => publishBatch(f.client, batch(), 0)),
    ).rejects.toThrow();
    expect(f.statements.at(-1)?.sql).toBe("ROLLBACK");
    expect(f.statements.some((s) => s.sql === "COMMIT")).toBe(false);
  }
});
test("unknown COMMIT outcome is not automatically retried or rolled back", async () => {
  const f = fake((sql) => sql === "COMMIT");
  await expect(
    atomic(f.client, () => publishBatch(f.client, batch(), 0)),
  ).rejects.toThrow();
  expect(f.statements.at(-1)?.sql).toBe("COMMIT");
  expect(
    f.statements.filter((s) => s.sql === "BEGIN TRANSACTION"),
  ).toHaveLength(1);
});
test("failed writer fence prevents raw or curated writes", async () => {
  const f = fake();
  f.client.query = async (sql) => {
    f.statements.push({ sql });
    return { rows: [] };
  };
  await expect(
    atomic(f.client, () => publishBatch(f.client, batch(), 10)),
  ).rejects.toThrow();
  expect(f.statements).toHaveLength(3);
});
test("connection boundary redacts raw driver failures and closes checkout", async () => {
  let closed = false;
  const f = fake();
  f.client.end = async () => {
    closed = true;
  };
  const op = createConnection({
    environment: {
      AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
      AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
      AMBIANCE_MOTHERDUCK_TOKEN: "test-not-a-secret",
    },
    clientFactory: () => f.client,
  });
  try {
    await op(async () => {
      throw new Error("private-driver-secret");
    });
    throw new Error("expected");
  } catch (error) {
    expect(String(error)).not.toContain("private-driver-secret");
  }
  expect(closed).toBe(true);
});
// Deterministic SQL contract proof, not a database engine test. Parent must run
// SQL execution/idempotence/rollback checks against the approved MotherDuck target.
test("publication SQL is bulk, season scoped, allowlisted and checkpointed last", async () => {
  const f = fake();
  await atomic(f.client, () => publishBatch(f.client, batch(), 0));
  expect(DDL.every((sql) => !sql.includes('"my_db"."nfl"'))).toBe(true);
  const inserts = f.statements.filter((s) => s.sql.startsWith("INSERT INTO"));
  expect(
    inserts.filter((s) => s.sql.includes("json_each")).length,
  ).toBeGreaterThan(5);
  for (const sql of MODELS.filter((s) => s.startsWith("DELETE FROM")))
    expect(sql).toContain("WHERE season=$1");
  for (const s of f.statements.filter(
    (s) => MODELS.includes(s.sql) && s.sql.includes("$1"),
  ))
    expect(s.values).toEqual([2025]);
  expect(ADDITIVE_KEYS).not.toContain("passerRating");
  expect(ADDITIVE_KEYS).not.toContain("yardsPerPassAttempt");
  expect(ADDITIVE_KEYS).not.toContain("completionPercentage");
  const checkpoint = f.statements.findIndex((s) =>
    s.sql.includes("checkpoints ("),
  );
  const validate = f.statements.findIndex((s) => s.sql === VALIDATE_SQL);
  expect(checkpoint).toBeGreaterThan(0);
  expect(validate).toBeGreaterThan(checkpoint);
  expect(f.statements.at(-1)?.sql).toBe("COMMIT");
});
