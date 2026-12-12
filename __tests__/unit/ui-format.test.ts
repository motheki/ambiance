import { describe, expect, test } from "vite-plus/test";
import {
  formatAverage,
  formatCfbStat,
  formatCount,
  formatMetric,
  formatPercent,
  formatPercentile,
  formatRecord,
  formatStat,
  MISSING,
  ordinalSuffix,
  statKind,
} from "../../src/lib/format";

describe("one number formatter", () => {
  test("counts are grouped integers; fractional counts keep one decimal", () => {
    expect(formatCount(3668)).toBe("3,668");
    expect(formatCount(0)).toBe("0");
    expect(formatCount(-5)).toBe("-5");
    expect(formatCount(4.5)).toBe("4.5");
    expect(formatCount(3668.0000001)).toBe("3,668");
    expect(formatCount(-0.0001)).toBe("0");
  });
  test("averages, ratings and percentages use one decimal; percentiles are integers", () => {
    expect(formatAverage(8)).toBe("8.0");
    expect(formatAverage(41.649)).toBe("41.6");
    expect(formatPercent(69.25)).toBe("69.3%");
    expect(formatStat(101.44, "rating")).toBe("101.4");
    expect(formatPercentile(91.6)).toBe("92");
    expect(formatPercentile(0)).toBe("0");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 63, 99, 100, 111].map(ordinalSuffix).join(" ")).toBe(
      "st nd rd th th th th st nd rd th th th",
    );
    expect(formatStat(2024, "year")).toBe("2024");
  });
  test("missing is a dash, never zero", () => {
    for (const value of [null, undefined, NaN, Infinity])
      for (const kind of ["count", "average", "percent", "rating", "percentile", "year"] as const)
        expect(formatStat(value as number, kind)).toBe(MISSING);
    expect(formatRecord(null, 2)).toBe(MISSING);
    expect(formatRecord(0, 0, 0)).toBe(MISSING);
    expect(formatRecord(12, 2)).toBe("12-2");
    expect(formatRecord(9, 3, 1)).toBe("9-3-1");
  });
  test("the same metric renders with the same precision whatever its source", () => {
    expect(statKind("completionPercentage", "Completion percentage")).toBe("percent");
    expect(statKind("passerRating", "Passer rating (observed REG games)")).toBe("rating");
    expect(statKind("pfr_rushing_yac_att", "Yards after contact per attempt")).toBe("average");
    expect(statKind("ngs_passing_avg_time_to_throw", "Time to throw (seconds)")).toBe("average");
    expect(statKind("yardsPerReception", "Yds/rec")).toBe("average");
    expect(statKind("passingYards", "Passing yards")).toBe("count");
    expect(statKind("draftYear", "Draft year")).toBe("year");
    expect(
      formatMetric({
        key: "pfr_passing_pressure_pct",
        value: 0.2149,
        displayValue: null,
      }),
    ).toBe("21.5%");
    expect(formatMetric({ key: "x", value: null, displayValue: "64.123456%" })).toBe("64.1%");
    expect(formatMetric({ key: "x", value: null, displayValue: "1,234" })).toBe("1,234");
    expect(formatMetric({ key: "x", value: null, displayValue: "NaN" })).toBe(MISSING);
    expect(formatMetric({ key: "record", value: null, displayValue: "10-2" })).toBe("10-2");
  });
  test("college formats map onto the same precision rules", () => {
    expect(formatCfbStat(5.4321, "dec2")).toBe("5.4");
    expect(formatCfbStat(200, "dec1")).toBe("200.0");
    expect(formatCfbStat(61.25, "pct1")).toBe("61.3%");
    expect(formatCfbStat(1500, "int")).toBe("1,500");
    expect(formatCfbStat(null, "int")).toBe(MISSING);
  });
});
