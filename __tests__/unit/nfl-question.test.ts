import { expect, test } from "vite-plus/test";
import { parseNflQuestion } from "../../src/lib/nfl-question-parser";
import { QUESTION_METRICS } from "../../src/lib/nfl-question-catalog";

test("conversational phrasing, abbreviations, names and years map to explicit metrics", () => {
  expect(parseNflQuestion("Who had the most passing yards in 2023?", 2025)).toMatchObject({
    metric: { key: "passingYards", label: "Passing yards" },
    season: 2023,
    playerName: null,
    explicitSeason: true,
  });
  for (const [question, key, name] of [
    ["rushing TDs leaders", "rushingTds", null],
    ["Who led the NFL in receiving touchdowns in the 2024 season?", "receivingTds", null],
    ["How many rushing yards did Derrick Henry have in 2020?", "rushingYards", "derrick henry"],
    ["Patrick Mahomes's passing yards in 2023", "passingYards", "patrick mahomes"],
    ["receiving yards for Ja’Marr Chase", "receivingYards", "ja'marr chase"],
    ["How many touchdowns did Mahomes throw in 2024?", "passingTds", "mahomes"],
    ["Show me A.J. Brown catches in 2024", "receptions", "a.j. brown"],
    ["2024 yards before contact leaders", "pfr_rushing_ybc", null],
    ["Derrick Henry yards after contact in 2024", "pfr_rushing_yac", "derrick henry"],
    ["CPOE leaders in 2024", "ngs_passing_completion_percentage_above_expectation", null],
    ["Top 5 QB hits in 2024", "QBHits", null],
  ] as const) {
    const parsed = parseNflQuestion(question);
    expect(parsed.metric.key).toBe(key);
    expect(parsed.playerName).toBe(name);
  }
});

test("supports bounded comparisons, team/position scopes, career and rate questions", () => {
  expect(
    parseNflQuestion("Compare Patrick Mahomes and Josh Allen passing yards in 2024").playerNames,
  ).toEqual(["patrick mahomes", "josh allen"]);
  expect(parseNflQuestion("Show me top 5 passing yards for the Chiefs in 2024")).toMatchObject({
    team: "KC",
    limit: 5,
  });
  expect(parseNflQuestion("Top 20 QB passing touchdowns 2024")).toMatchObject({
    position: "QB",
    limit: 20,
  });
  expect(parseNflQuestion("Tom Brady career passing yards").career).toBe(true);
  expect(parseNflQuestion("postseason passing yards leaders in 2024").seasonType).toBe("POST");
  expect(parseNflQuestion("receiving yards per game leaders 2024").perGame).toBe(true);
  expect(parseNflQuestion("yards per carry leaders 2024").metric.key).toBe("yardsPerCarry");
  expect(parseNflQuestion("QB interceptions leaders 2024").metric.key).toBe("interceptions");
  const now = new Date();
  const currentSeason = now.getUTCFullYear() - (now.getUTCMonth() < 2 ? 1 : 0);
  expect(parseNflQuestion("most passing yards last season").season).toBe(currentSeason - 1);
  expect(parseNflQuestion("most passing yards this season").season).toBe(currentSeason);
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
    expect(parseNflQuestion(`${metric.label} leaders in 2024`).metric.key).toBe(metric.key);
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
