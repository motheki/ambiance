import { expect, test } from "vitest";
import {
  cachedMetric,
  metric,
  sumMetrics,
  weeklyMetrics,
} from "./model_metrics";

test("season-local metric cache preserves labels, zero/null and immutable identity", () => {
  const make = cachedMetric();
  for (const value of [null, 0, 1, -1, 0.5]) {
    const expected = metric("passing", "passingYards", value);
    const actual = make("passing", "passingYards", value);
    expect(actual).toEqual(expected);
    expect(make("passing", "passingYards", value, expected.label)).toBe(actual);
    expect(make("passing", "passingYards", value)).toBe(actual);
    expect(Object.isFrozen(actual)).toBe(true);
  }
  expect(make("passing", "passingYards", 0)).not.toBe(
    make("passing", "passingYards", null),
  );
  expect(cachedMetric()("passing", "passingYards", 0)).not.toBe(
    make("passing", "passingYards", 0),
  );
});

test("metric cache keys keep categories, keys and custom labels distinct", () => {
  const make = cachedMetric();
  for (const [category, key, label] of [
    ["passing", "passingYards", undefined],
    ["passing", "passingYards", ""],
    ["passing", "passingYards", "custom"],
    ["team", "passingYards", "custom"],
    ["passing", "passingAttempts", "custom"],
    ["a/b", "c", "custom"],
    ["a", "b/c", "custom"],
  ] as const) {
    expect(make(category, key, 1, label)).toEqual(
      metric(category, key, 1, label),
    );
  }
  for (const value of [NaN, Infinity, -Infinity])
    expect(() => make("passing", "passingYards", value)).toThrow(
      "Non-finite aggregate",
    );
});

test("precompiled weekly columns preserve current-column precedence and team exclusions", () => {
  const row = {
    attempts: "0",
    passing_interceptions: "",
    interceptions: "7",
    sacks: "2",
    fantasy_points: "3",
  };
  const make = cachedMetric();
  expect(weeklyMetrics(row, false, make)).toEqual([
    metric("passing", "passingAttempts", 0),
    metric("passing", "interceptions", null),
    metric("passing", "sacksTaken", 2),
    metric("fantasy", "fantasyPoints", 3),
  ]);
  expect(weeklyMetrics(row, true, make)).toEqual([
    metric("team", "passingAttempts", 0),
    metric("team", "interceptions", null),
    metric("team", "sacksTaken", 2),
  ]);
});

test("cached aggregation retains pure values without mutating weekly facts", () => {
  const make = cachedMetric();
  const rows = [
    { passing_yards: "0", attempts: "" },
    { passing_yards: "20", attempts: "5" },
  ];
  const weekly = rows.map((row) => weeklyMetrics(row, false, make));
  const before = JSON.stringify(weekly);
  expect(sumMetrics(weekly, make)).toEqual(
    sumMetrics(rows.map((row) => weeklyMetrics(row))),
  );
  expect(JSON.stringify(weekly)).toBe(before);
});
