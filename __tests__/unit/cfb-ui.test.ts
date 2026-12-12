import { describe, expect, test } from "vite-plus/test";
import {
  cfbGameHref,
  cfbLogo,
  cfbSectionHref,
  cfbWeekName,
  cfbWeekParam,
  parseCfbWeek,
} from "../../src/components/cfb-ui";
import {
  CFB_CATEGORIES,
  categoriesFor,
  cfbLookup,
  cfbStat,
  keyStats,
  lineStats,
  sumStats,
} from "../../src/components/college/stat-columns";
import { formatStat } from "../../src/lib/format";
import { LEAGUES } from "../../src/components/layout/nav-config";

describe("college links", () => {
  test("sections keep the season and filters; empty filters are dropped", () => {
    expect(
      cfbSectionHref("players", 2025, {
        group: "QB",
        team: "",
        page: undefined,
      }),
    ).toBe("/college/players?season=2025&group=QB");
    expect(cfbSectionHref("", null)).toBe("/college");
    expect(cfbGameHref("401")).toBe("/college/games/401");
  });
  test("college has the NFL's five sections, then recruiting", () => {
    const [nfl, college] = LEAGUES;
    expect(college.sections.map((s) => s.label)).toEqual([
      ...nfl.sections.map((s) => s.label),
      "Recruiting",
    ]);
  });
  test("logos come from ESPN numeric ids only", () => {
    expect(cfbLogo("2641")).toBe("https://a.espncdn.com/i/teamlogos/ncaa/500/2641.png");
    expect(cfbLogo("abc")).toBeNull();
    expect(cfbLogo(null)).toBeNull();
  });
  test("weeks round-trip through the URL and the postseason says so", () => {
    expect(cfbWeekParam("regular", 13)).toBe("13");
    expect(cfbWeekParam("postseason", 1)).toBe("post-1");
    expect(parseCfbWeek("post-1")).toEqual({
      seasonType: "postseason",
      week: 1,
    });
    expect(parseCfbWeek("13")).toEqual({ seasonType: "regular", week: 13 });
    expect(parseCfbWeek("99")).toBeUndefined();
    expect(parseCfbWeek("x")).toBeUndefined();
    expect(cfbWeekName("postseason", 1)).toBe("Postseason");
    expect(cfbWeekName("regular", 4)).toBe("Week 4");
  });
});

describe("college statistic columns", () => {
  test("interceptions join Defense and returns merge, with unambiguous abbreviations", () => {
    const defense = CFB_CATEGORIES.find((c) => c.id === "defense")!;
    expect(defense.columns.map((c) => c.abbr)).toContain("INT YDS");
    const returns = CFB_CATEGORIES.find((c) => c.id === "returns")!;
    expect(returns.columns.map((c) => c.abbr).slice(0, 2)).toEqual(["KR", "KR YDS"]);
    expect(new Set(CFB_CATEGORIES.map((c) => c.id)).size).toBe(CFB_CATEGORIES.length);
  });
  test("values come from the stat line; missing stays missing and rates use one decimal", () => {
    const get = cfbLookup({
      passing: { cmp: 30, att: 40, yds: 333, td: 3, int: null },
    });
    const { column: pct } = cfbStat("passing.pct");
    expect(formatStat(pct.value(get), pct.kind)).toBe("75.0%");
    expect(cfbStat("passing.int").column.value(get)).toBeNull();
    expect(cfbStat("passing.rtg").column.kind).toBe("rating");
    expect(cfbStat("rushing.yds").column.value(get)).toBeNull();
    expect(cfbStat("rushing.ypc").column.kind).toBe("average");
  });
  test("career sums add counts, keep the longest play and never invent categories", () => {
    const total = sumStats([
      { rushing: { att: 10, yds: 50, td: 1, long: 20 } },
      { rushing: { att: 5, yds: 40, td: null, long: 35 } },
      null,
    ]);
    expect(total.rushing).toEqual({ att: 15, yds: 90, td: 1, long: 35 });
    expect(total.passing).toBeUndefined();
  });
  test("groups pick their own lines, key stats and categories first", () => {
    expect(lineStats("QB").map((r) => r.column.id)).toContain("passing.rtg");
    expect(lineStats(null).map((r) => r.column.id)).toContain("defense.tackles");
    expect(lineStats("OL")).toEqual([]);
    expect(keyStats("TE").map((r) => r.column.id)[0]).toBe("receiving.rec");
    const get = cfbLookup({
      receiving: { rec: 2, yds: 20, td: 0, long: 12 },
      rushing: { att: 1, yds: 3, td: 0, long: 3 },
    });
    expect(categoriesFor("RB", [get]).map((c) => c.id)).toEqual(["rushing", "receiving"]);
    expect(categoriesFor("QB", [get]).map((c) => c.id)).toEqual(["rushing", "receiving"]);
  });
});
