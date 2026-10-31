import { expect, test } from "bun:test";
import {
  createNflQuestionStore,
  nflQuestionPlan,
  parseNflQuestion,
} from "../../src/lib/nfl-question";
import type { SqlClient } from "../../src/lib/motherduck";

test("questions accept one explicit metric and season, overriding the default season", () => {
  expect(
    parseNflQuestion("Who had the most passing yards in 2023?", 2025),
  ).toEqual({
    metric: { key: "passingYards", label: "Passing yards" },
    season: 2023,
    playerName: null,
  });
  expect(parseNflQuestion("rushing TDs leaders").metric.key).toBe("rushingTds");
  expect(
    parseNflQuestion(
      "Who led the NFL in receiving touchdowns in the 2024 season?",
    ).season,
  ).toBe(2024);
  expect(
    parseNflQuestion("How many rushing yards did Derrick Henry have in 2020?")
      .playerName,
  ).toBe("derrick henry");
  expect(
    parseNflQuestion("Patrick Mahomes's passing yards in 2023").playerName,
  ).toBe("patrick mahomes");
  expect(parseNflQuestion("receiving yards for Ja’Marr Chase").playerName).toBe(
    "ja'marr chase",
  );
});

test("unsupported scopes, mixed metrics, extra qualifiers, and injection are rejected", () => {
  for (const question of [
    "career passing yards leaders",
    "passing yards leaders in 2023 and 2024",
    "passing yards leaders since 2020",
    "passing yards leaders in 2023 playoffs",
    "passing yards per game leaders",
    "passing yards leaders against the Bills",
    "Patrick Mahomes rushing yards and passing yards",
    "rushing yards passing yards",
    "most passing yards last year",
    "most passing yards in 2023 garbage",
    "most passing yards in 2030",
    "SELECT passing yards FROM players",
    "Robert'); DROP TABLE players;-- passing yards",
    "passing yards leaders in 2023 in 2023",
    "",
    "x".repeat(201),
  ])
    expect(() => parseNflQuestion(question)).toThrow();
});

test("SQL is read-only and bounded; exact normalized player names stay in parameters", () => {
  const parsed = parseNflQuestion("Ja'Marr Chase receiving yards in 2024");
  const plan = nflQuestionPlan(parsed, 2024);
  expect(plan.params).toEqual([2024, "ja'marr chase"]);
  expect(plan.sql).not.toContain("ja'marr");
  expect(plan.sql).toContain("name_key=$2");
  expect(plan.sql).toContain("LIMIT 10");
  expect(plan.sql).toContain("rank() OVER");
  expect(plan.sql).toContain("value IS NOT NULL");
  expect(() =>
    nflQuestionPlan(
      { ...parsed, metric: { key: "unsafe" as never, label: "Passing yards" } },
      2024,
    ),
  ).toThrow();
});

const environment = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "test-only",
};
function fixture(resultRows: Record<string, unknown>[] = []) {
  const statements: { sql: string; params?: unknown[] }[] = [];
  let ended = false;
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {
      ended = true;
    },
    query: async (sql, params) => {
      statements.push({ sql, params });
      if (sql.startsWith("SELECT max")) return { rows: [{ season: 2025 }] };
      if (sql.startsWith("WITH scored")) return { rows: resultRows };
      if (sql.startsWith("SELECT profile"))
        return {
          rows: [
            {
              sources: JSON.stringify([
                {
                  name: "nflverse",
                  url: "https://github.com/nflverse/nflverse-data",
                  license: "CC-BY-4.0",
                  rows: 1,
                  retrievedAt: "2026-01-01",
                },
              ]),
            },
          ],
        };
      return { rows: [] };
    },
  };
  return {
    answer: createNflQuestionStore({
      environment,
      clientFactory: () => client,
    }),
    statements,
    ended: () => ended,
  };
}
test("answers choose latest season with observed metric, retain zero and include provenance", async () => {
  const f = fixture([
    {
      id: "00-0033873",
      name: "Example Player",
      team_id: "KC",
      position: "QB",
      value: 0,
      rank: 1,
    },
  ]);
  const result = await f.answer("passing yards leaders");
  expect(result.season).toBe(2025);
  expect(result.rows[0].value).toBe(0);
  expect(result.rows[0].playerId).toBe("00-0033873");
  expect(result.rows[0].team).toBe("KC");
  expect(result.sources[0].name).toBe("nflverse");
  expect(f.statements[0].sql).toBe("BEGIN TRANSACTION");
  expect(f.statements.at(-1)?.sql).toBe("COMMIT");
  expect(f.ended()).toBe(true);
});
test("explicit seasons never silently fall back, empty results say missing rather than zero", async () => {
  const f = fixture();
  const result = await f.answer("Patrick Mahomes passing yards in 2023", 2025);
  expect(result.season).toBe(2023);
  expect(result.rows).toEqual([]);
  expect(result.explanation).toContain("Missing data is not zero");
  expect(f.statements.some((s) => s.sql.startsWith("SELECT max"))).toBe(false);
});
test("duplicate full names are never combined or arbitrarily selected", async () => {
  const f = fixture([
    { id: "a", name: "Same Name", value: 1, rank: 1 },
    { id: "b", name: "Same Name", value: 1, rank: 1 },
  ]);
  await expect(
    f.answer("Same Name passing yards in 2023"),
  ).rejects.toMatchObject({ code: "AMBIGUOUS_PLAYER", status: 400 });
});
