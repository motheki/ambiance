import { expect, test } from "bun:test";
import { atomic } from "../../src/lib/motherduck";
import { publishBatch } from "../../src/lib/football/ingest";
import { batch, fake } from "../fixtures/football-import";

const directParameter = /json_each\s*\(\s*\$\d+/i;

test("all importer JSON bind parameters use PG-compatible typed lateral expansion, including inventory", async () => {
  const source = await Bun.file(
    new URL("../../src/lib/football/ingest.ts", import.meta.url),
  ).text();
  expect(source).not.toMatch(directParameter);
  const expansions = [
    ...source.matchAll(
      /FROM \(SELECT \$(\d+)::JSON AS document\) input, LATERAL json_each\(input\.document\)/g,
    ),
  ];
  expect(expansions).toHaveLength(17); // 16 statements; reconciliation has two local subqueries.
  expect([...new Set(expansions.map((m) => m[1]))].sort()).toEqual([
    "1",
    "2",
    "3",
    "4",
  ]);
  expect(source).toContain("json_each(s.metrics)"); // Column-based expansion stays unchanged.
  expect(source).toContain(
    "SELECT $1::VARCHAR,$2::INTEGER,'SEASON_STAT_DISAGREEMENT'",
  );
  const f = fake();
  await atomic(f.client, () => publishBatch(f.client, batch(), 0));
  for (const { sql, values } of f.statements) {
    expect(sql).not.toMatch(directParameter);
    for (const parameter of sql.matchAll(/SELECT \$(\d+)::JSON AS document/g)) {
      const value = values?.[Number(parameter[1]) - 1];
      expect(value === null || typeof value === "string").toBe(true);
      if (value !== null)
        expect(Array.isArray(JSON.parse(String(value)))).toBe(true);
    }
  }
});

test("hostile JSON and scalar values stay bound and cannot alter publication SQL", async () => {
  const marker = `pg_json_injection_' ); DROP SCHEMA football_staging CASCADE; -- $4 \\"`;
  const hostile = batch();
  hostile.runId = marker;
  hostile.documents[0].payload = { note: marker };
  hostile.games[0].playerStats[0].player.name = marker;
  hostile.roster = [hostile.games[0].playerStats[0].player];
  hostile.validations = [
    { code: "TEST", severity: "warning", entityId: "401", detail: marker },
  ];
  hostile.capabilities = [
    { entityId: marker, kind: "roster", status: "available" },
  ];
  const clean = fake(),
    injected = fake();
  await atomic(clean.client, () => publishBatch(clean.client, batch(), 0));
  await atomic(injected.client, () =>
    publishBatch(injected.client, hostile, 0),
  );
  expect(injected.statements.map((s) => s.sql)).toEqual(
    clean.statements.map((s) => s.sql),
  );
  expect(injected.statements.map((s) => s.sql).join("\n")).not.toContain(
    "pg_json_injection_",
  );
  const raw = injected.statements.find((s) =>
    s.sql.startsWith('INSERT INTO "my_db"."football_raw".documents'),
  )!;
  expect(JSON.parse(String(raw.values?.[0]))[0].payload.note).toBe(marker);
  const rosterDelete = injected.statements.find((s) =>
    s.sql.includes("origin='roster' AND team_id IN"),
  )!;
  expect(JSON.parse(String(rosterDelete.values?.[1]))).toEqual([marker]);
  expect(rosterDelete.sql).toContain(
    "FROM (SELECT $2::JSON AS document) input, LATERAL json_each(input.document)",
  );
});
