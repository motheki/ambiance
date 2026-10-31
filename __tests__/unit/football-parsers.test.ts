import { describe, expect, test } from "bun:test";
import {
  categorizedMetrics,
  keyedMetrics,
  numeric,
  parseRoster,
  parseSummary,
  parseTeam,
  passerRating,
} from "../../src/lib/football/parse";
import { summary } from "../fixtures/football";
describe("direct ESPN parsing", () => {
  test("keyed boxscores, composite passing stats, colors and drives", () => {
    const g = parseSummary(summary(), 2025, 2, "401");
    expect(g.game.week).toBe(1);
    expect(g.playerStats).toHaveLength(1);
    expect(
      g.playerStats[0].metrics.find((m) => m.key === "completions")?.value,
    ).toBe(20);
    expect(g.playerStats[0].player.rating).toBeNull();
    expect(g.teams[0].color).toBe("#004c54");
    expect(g.plays).toHaveLength(1);
    expect(g.validations).toEqual([]);
  });
  test("historic no drives is unavailable, not zero plays corroboration", () => {
    const body = summary("190913007", 1999);
    delete (body as { drives?: unknown }).drives;
    const g = parseSummary(body, 1999, 2, "190913007");
    expect(g.plays).toEqual([]);
    expect(g.validations.some((v) => v.code === "PLAYS_UNAVAILABLE")).toBe(
      true,
    );
  });
  test("reject identity, season, stat alignment and duplicate keys", () => {
    expect(() => parseSummary(summary(), 2025, 2, "999")).toThrow();
    expect(() => parseSummary(summary(), 2024, 2, "401")).toThrow();
    expect(() => parseSummary(summary(), 2025, 3, "401")).toThrow();
    expect(() => keyedMetrics("passing", ["a"], [], [])).toThrow();
    expect(() => keyedMetrics("passing", ["a", "a"], [], ["1", "2"])).toThrow();
  });
  test("missing/composite/rate values are not invented", () => {
    expect(numeric("-")).toBeNull();
    expect(numeric("1/2")).toBeNull();
    expect(numeric("1,234")).toBe(1234);
    expect(numeric("")).toBeNull();
    expect(parseRoster({ athletes: [] }, 2025, "21")).toEqual([]);
    expect(
      parseTeam({
        id: "21",
        name: "Eagles",
        logo: "https://evil.example/logo.png",
        color: "javascript:",
      }).logo,
    ).toBeNull();
  });
  test("same-provider disagreements are explicitly identified", () => {
    const s = summary();
    s.boxscore.teams[0].statistics[0].value = 100;
    expect(parseSummary(s, 2025, 2, "401").validations[0].code).toBe(
      "RUSHING_TOTAL_DISAGREEMENT",
    );
  });
  test("core categorized season stats retain category and source values", () => {
    expect(
      categorizedMetrics({
        splits: {
          categories: [
            {
              name: "passing",
              stats: [
                {
                  name: "passingYards",
                  displayName: "Passing yards",
                  value: 4000,
                  displayValue: "4,000",
                },
              ],
            },
          ],
        },
      }),
    ).toEqual([
      {
        category: "passing",
        key: "passingYards",
        label: "Passing yards",
        value: 4000,
        displayValue: "4,000",
      },
    ]);
  });
  test("NFL passer rating is correctly clamped and undefined with no attempts", () => {
    expect(passerRating(20, 20, 400, 4, 0)).toBeCloseTo(158.33333, 4);
    expect(passerRating(0, 0, 0, 0, 0)).toBeNull();
    expect(passerRating(0, 20, 0, 0, 5)).toBe(0);
  });
});
