import { expect, test } from "bun:test";
import {
  createNflQuestionStore,
  nflQuestionPlan,
  parseNflQuestion,
} from "../../src/lib/nfl-question";
import { QUESTION_METRICS } from "../../src/lib/nfl-question-catalog";
import { isNflQuestionResult } from "../../src/lib/nfl-question-types";
import type { SqlClient } from "../../src/lib/motherduck";

test("conversational phrasing, abbreviations, names and years map to explicit metrics", () => {
  expect(
    parseNflQuestion("Who had the most passing yards in 2023?", 2025),
  ).toMatchObject({
    metric: { key: "passingYards", label: "Passing yards" },
    season: 2023,
    playerName: null,
    explicitSeason: true,
  });
  for (const [question, key, name] of [
    ["rushing TDs leaders", "rushingTds", null],
    [
      "Who led the NFL in receiving touchdowns in the 2024 season?",
      "receivingTds",
      null,
    ],
    [
      "How many rushing yards did Derrick Henry have in 2020?",
      "rushingYards",
      "derrick henry",
    ],
    [
      "Patrick Mahomes's passing yards in 2023",
      "passingYards",
      "patrick mahomes",
    ],
    ["receiving yards for Ja’Marr Chase", "receivingYards", "ja'marr chase"],
    ["How many touchdowns did Mahomes throw in 2024?", "passingTds", "mahomes"],
    ["Show me A.J. Brown catches in 2024", "receptions", "a.j. brown"],
    ["2024 yards before contact leaders", "pfr_rushing_ybc", null],
    [
      "Derrick Henry yards after contact in 2024",
      "pfr_rushing_yac",
      "derrick henry",
    ],
    [
      "CPOE leaders in 2024",
      "ngs_passing_completion_percentage_above_expectation",
      null,
    ],
    ["Top 5 QB hits in 2024", "QBHits", null],
  ] as const) {
    const parsed = parseNflQuestion(question);
    expect(parsed.metric.key).toBe(key);
    expect(parsed.playerName).toBe(name);
  }
});

test("supports bounded comparisons, team/position scopes, career and rate questions", () => {
  expect(
    parseNflQuestion(
      "Compare Patrick Mahomes and Josh Allen passing yards in 2024",
    ).playerNames,
  ).toEqual(["patrick mahomes", "josh allen"]);
  expect(
    parseNflQuestion("Show me top 5 passing yards for the Chiefs in 2024"),
  ).toMatchObject({ team: "KC", limit: 5 });
  expect(parseNflQuestion("Top 20 QB passing touchdowns 2024")).toMatchObject({
    position: "QB",
    limit: 20,
  });
  expect(parseNflQuestion("Tom Brady career passing yards").career).toBe(true);
  expect(
    parseNflQuestion("postseason passing yards leaders in 2024").seasonType,
  ).toBe("POST");
  expect(
    parseNflQuestion("receiving yards per game leaders 2024").perGame,
  ).toBe(true);
  expect(parseNflQuestion("yards per carry leaders 2024").metric.key).toBe(
    "yardsPerCarry",
  );
  expect(parseNflQuestion("QB interceptions leaders 2024").metric.key).toBe(
    "interceptions",
  );
  const now = new Date();
  const currentSeason = now.getUTCFullYear() - (now.getUTCMonth() < 2 ? 1 : 0);
  expect(parseNflQuestion("most passing yards last season").season).toBe(
    currentSeason - 1,
  );
  expect(parseNflQuestion("most passing yards this season").season).toBe(
    currentSeason,
  );
});

test("names and roster phrases without a statistic become profile discovery", () => {
  expect(parseNflQuestion("Find A.J. Brown")).toMatchObject({
    discovery: true,
    playerName: "a.j. brown",
  });
  expect(parseNflQuestion("Tom Brady stats")).toMatchObject({
    discovery: true,
    playerName: "tom brady",
  });
  expect(parseNflQuestion("quarterbacks for the Chiefs")).toMatchObject({
    discovery: true,
    team: "KC",
    position: "QB",
    playerName: null,
  });
});

test("every offered statistic has a parser mapping", () => {
  expect(QUESTION_METRICS.length).toBeGreaterThan(40);
  for (const metric of QUESTION_METRICS)
    expect(parseNflQuestion(`${metric.label} leaders in 2024`).metric.key).toBe(
      metric.key,
    );
});

test("unknown qualifiers, impossible scopes, mixed stats and injection never become silent answers", () => {
  for (const question of [
    "passing yards leaders in 2023 and 2024",
    "passing yards leaders since 2020",
    "passing yards leaders against the Bills",
    "Patrick Mahomes rushing yards and passing yards",
    "rushing yards passing yards",
    "most passing yards in 2023 garbage",
    "most passing yards in 2030",
    "SELECT passing yards FROM players",
    "Robert'); DROP TABLE players;-- passing yards",
    "passing yards leaders in 2023 in 2023",
    "career CPOE leaders",
    "yards after contact per game leaders",
    "postseason separation leaders",
    "yards per carry per game leaders",
    "career passing yards in 2024",
    "top 100 passing yards",
    "",
    "x".repeat(201),
  ])
    expect(() => parseNflQuestion(question)).toThrow();
});

test("plans select allowlisted fields and parameterize all identity and team filters", () => {
  const parsed = parseNflQuestion("Ja'Marr Chase receiving yards in 2024");
  const plan = nflQuestionPlan(parsed, 2024, ["00-0036900"]);
  expect(plan.params).toEqual([2024, 2, null, null, "00-0036900"]);
  expect(plan.sql).not.toContain("ja'marr");
  expect(plan.sql).not.toContain("00-0036900");
  expect(plan.sql).toContain("id IN ($5)");
  expect(plan.sql).toContain("LIMIT 10");
  expect(plan.sql).toContain("rank() OVER");
  expect(plan.sql).toContain("value IS NOT NULL AND isfinite(value)");
  expect(
    nflQuestionPlan(parseNflQuestion("passing yards for the Chiefs 2024"), 2024)
      .params[3],
  ).toBe("KC");
  expect(() =>
    nflQuestionPlan(
      { ...parsed, metric: { key: "unsafe", label: "Passing yards" } },
      2024,
    ),
  ).toThrow();
  expect(
    nflQuestionPlan(parseNflQuestion("career passing yards leaders"), 2024)
      .params[0],
  ).toBe(null);
  expect(
    nflQuestionPlan(parseNflQuestion("CPOE leaders 2024"), 2024).sql,
  ).toContain("player_enrichment");
});
const environment = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "test-only",
};
const player = {
  id: "00-0033873",
  name: "Patrick Mahomes",
  position: "QB",
  season: 2024,
  team: "KC",
};
function fixture(
  resultRows: Record<string, unknown>[] = [],
  candidates: Record<string, unknown>[] = [player],
  latest: Record<string, unknown> = { season: 2024 },
) {
  const statements: { sql: string; params?: unknown[] }[] = [];
  let ended = false;
  const client: SqlClient = {
    connect: async () => {},
    end: async () => {
      ended = true;
    },
    query: async (sql, params) => {
      statements.push({ sql, params });
      if (sql.startsWith("WITH candidates")) return { rows: candidates };
      if (sql.startsWith("SELECT max")) return { rows: [latest] };
      if (sql.startsWith("WITH observed")) return { rows: resultRows };
      if (sql.startsWith("SELECT sources"))
        return {
          rows: [
            {
              sources: [
                {
                  name: "nflverse",
                  url: "https://github.com/nflverse/nflverse-data",
                  license: "CC-BY-4.0",
                  rows: 1,
                  retrievedAt: "2026-01-01",
                },
              ],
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
test("observed zero survives, latest available metric season is selected, and source metadata is retained", async () => {
  const f = fixture([{ ...player, team_id: "KC", value: 0, rank: 1 }]);
  const result = await f.answer("passing yards leaders");
  expect(result.season).toBe(2024);
  expect(result.rows[0].value).toBe(0);
  expect(result.sources[0].name).toBe("nflverse");
  expect(f.statements[0].sql).toBe("BEGIN TRANSACTION");
  expect(f.statements.at(-1)?.sql).toBe("COMMIT");
  expect(f.ended()).toBe(true);
  expect(isNflQuestionResult(result)).toBe(true);
});
test("explicit seasons never fall back and unavailable stats never become zero", async () => {
  const f = fixture();
  const result = await f.answer("Patrick Mahomes passing yards in 2023", 2025);
  expect(result.season).toBe(2023);
  expect(result.rows).toEqual([]);
  expect(result.explanation).toContain("Missing data is not zero");
  expect(f.statements.some((s) => s.sql.startsWith("SELECT max"))).toBe(false);
});
test("ambiguous names offer profile choices without merging players or selecting a first match", async () => {
  const f = fixture(
    [],
    [
      { ...player, id: "00-0000001", name: "Same Name" },
      { ...player, id: "00-0000002", name: "Same Name" },
    ],
  );
  const result = await f.answer("Same Name passing yards in 2024");
  expect(result.kind).toBe("players");
  expect(result.matches?.length).toBe(2);
  expect(result.rows).toEqual([]);
  expect(f.statements.some((s) => s.sql.startsWith("WITH observed"))).toBe(
    false,
  );
});
test("retired player discovery is not hidden by the currently selected season", async () => {
  const f = fixture([], [{ ...player, name: "Tom Brady", season: 2022 }]);
  const result = await f.answer("Find Tom Brady", 2026);
  expect(result.matches?.[0].season).toBe(2022);
  expect(
    f.statements.find((s) => s.sql.startsWith("WITH candidates"))?.params?.[0],
  ).toBe(null);
});
test("QB interceptions resolve to interceptions thrown", async () => {
  const f = fixture([{ ...player, team_id: "KC", value: 11, rank: 1 }]);
  const result = await f.answer("Mahomes interceptions in 2024");
  expect(result.metric.key).toBe("interceptions");
  expect(result.metric.label).toBe("Interceptions thrown");
  expect(
    f.statements.find((s) => s.sql.startsWith("WITH observed"))?.sql,
  ).toContain("category='passing'");
});
test("client contract rejects unsafe links and nonfinite statistics", async () => {
  const result = await fixture([
    { ...player, team_id: "KC", value: 1, rank: 1 },
  ]).answer("passing yards leaders");
  expect(
    isNflQuestionResult({
      ...result,
      rows: [{ ...result.rows[0], value: Infinity }],
    }),
  ).toBe(false);
  expect(
    isNflQuestionResult({
      ...result,
      rows: [{ ...result.rows[0], playerId: "../../admin" }],
    }),
  ).toBe(false);
  expect(isNflQuestionResult({ ...result, kind: "unknown" })).toBe(false);
  expect(
    isNflQuestionResult({
      ...result,
      matches: [{ playerId: "a", name: "Name", season: 2 }],
    }),
  ).toBe(false);
});

test("selected season is honored when the named player has that statistic", async () => {
  const f = fixture(
    [{ ...player, team_id: "KC", value: 1, rank: 1 }],
    [player],
    { season: 2026, requested_available: 1 },
  );
  const result = await f.answer("Mahomes passing yards", 2024);
  expect(result.season).toBe(2024);
  expect(
    f.statements.find((s) => s.sql.startsWith("WITH observed"))?.params?.[0],
  ).toBe(2024);
});
test("fallback is disclosed and career comparisons do not require overlapping seasons", async () => {
  const f = fixture(
    [{ ...player, team_id: "KC", value: 1, rank: 1 }],
    [player],
    { season: 2024, requested_available: 0 },
  );
  const result = await f.answer("Mahomes passing yards", 2026);
  expect(result.explanation).toContain("No matching observation in 2026");
  const career = fixture([{ ...player, team_id: "KC", value: 1, rank: 1 }]);
  await career.answer("Compare Tom Brady and Joe Montana career passing yards");
  expect(
    career.statements.find((s) => s.sql.startsWith("SELECT max"))?.sql,
  ).toContain("HAVING count(DISTINCT player_id)>=1");
});
test("rate leaderboards require disclosed sample sizes while named player observations remain available", () => {
  expect(
    nflQuestionPlan(parseNflQuestion("yards per carry leaders 2024"), 2024).sql,
  ).toContain("HAVING sum(value) FILTER(WHERE key='rushingAttempts')>=50");
  expect(
    nflQuestionPlan(
      parseNflQuestion("Derrick Henry yards per carry 2024"),
      2024,
    ).sql,
  ).not.toContain("HAVING");
});
