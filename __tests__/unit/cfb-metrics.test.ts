import { describe, expect, test } from "bun:test";
import {
  CFB_AXES,
  CFB_GROUP_AXES,
  CFB_GROUPS,
  CFB_LEADERS,
  CFB_STAT_TABLES,
  CFB_TEAM_LEADER_KEYS,
  formatCfb,
  inferGroup,
  passerRating,
  positionGroup,
  productionSummary,
  ratio,
  type CfbStats,
} from "../../src/lib/cfb/metrics";
import { currentCfbSeason, isCfbSeason, MIN_CFB_SEASON } from "../../src/lib/cfb/season";
import {
  cfbPlayerHref,
  cfbSeasonValue,
  cfbTeamHref,
  cfbTeamStyle,
  isCfbId,
  recordOrDash,
  recordText,
  retrievedText,
} from "../../src/components/cfb-ui";

const passing = { cmp: 273, att: 379, yds: 3535, td: 41, int: 6 };

describe("formatting", () => {
  test("unknown values render as a dash, never as zero", () => {
    for (const value of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY])
      expect(formatCfb(value)).toBe("—");
    expect(formatCfb(0)).toBe("0");
    expect(formatCfb(3535)).toBe("3,535");
    expect(formatCfb(14.5)).toBe("14.5");
    expect(formatCfb(9.327, "dec1")).toBe("9.3");
    expect(formatCfb(7.5432, "dec2")).toBe("7.54");
    expect(formatCfb(72.03, "pct1")).toBe("72.0%");
  });
  test("ratios stay unknown without both operands or with an empty denominator", () => {
    expect(ratio(10, 4)).toBe(2.5);
    expect(ratio(1, 4, 100)).toBe(25);
    for (const [a, b] of [
      [null, 4],
      [10, null],
      [10, 0],
      [undefined, 4],
    ] as const)
      expect(ratio(a, b)).toBeNull();
  });
  test("NCAA passer rating", () => {
    expect(passerRating(passing)).toBeCloseTo(182.91, 2);
    expect(passerRating(undefined)).toBeNull();
    expect(passerRating({ ...passing, att: 0 })).toBeNull();
    expect(passerRating({ ...passing, int: null })).toBeNull();
  });
});

describe("definitions", () => {
  test("every table column, axis and leader reads only what a player recorded", () => {
    const empty: CfbStats = {};
    for (const table of CFB_STAT_TABLES)
      for (const column of table.columns) expect(column.value(empty)).toBeNull();
    const input = { stats: empty, games: 0, teamGames: 0 };
    for (const axis of Object.values(CFB_AXES)) expect(axis.value(input)).toBeNull();
    for (const leader of CFB_LEADERS) expect(leader.value(input)).toBeNull();
  });
  test("axis keys are unique per group and every group is defined", () => {
    for (const group of CFB_GROUPS) {
      const keys = CFB_GROUP_AXES[group].map((axis) => axis.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const key of keys) expect(CFB_AXES).toHaveProperty(key);
    }
    expect(CFB_GROUP_AXES.OL).toEqual([]);
    for (const key of CFB_TEAM_LEADER_KEYS) expect(CFB_LEADERS.map((l) => l.key)).toContain(key);
  });
  test("rate axes are gated by sample size relative to team games", () => {
    const input = (att: number) => ({
      stats: { passing: { ...passing, att } },
      games: 12,
      teamGames: 12,
    });
    expect(CFB_AXES.cmpPct.qualifies!(input(60))).toBe(true);
    expect(CFB_AXES.cmpPct.qualifies!(input(59))).toBe(false);
    expect(CFB_AXES.intPct.higherIsBetter).toBe(false);
    expect(CFB_AXES.passYdsG.value(input(379))).toBeCloseTo(3535 / 12);
  });
});

describe("position groups", () => {
  test("roster positions map to peer groups; generic ones do not", () => {
    expect(positionGroup("QB")).toBe("QB");
    expect(positionGroup("pk")).toBe("K");
    expect(positionGroup("EDGE")).toBe("DL");
    expect(positionGroup("S")).toBe("DB");
    expect(positionGroup("FB")).toBe("RB");
    for (const unknown of ["-", "", "ATH", "KR", null, undefined])
      expect(positionGroup(unknown)).toBeNull();
  });
  test("a group is inferred from production only when a role is clear", () => {
    const rushing = { att: 120, yds: 600, td: 5, long: 40 };
    const receiving = { rec: 40, yds: 500, td: 3, long: 50 };
    expect(inferGroup({ passing })).toBe("QB");
    expect(inferGroup({ rushing })).toBe("RB");
    expect(inferGroup({ receiving })).toBe("REC");
    expect(inferGroup({ rushing: { ...rushing, att: 10 }, receiving })).toBe("REC");
    expect(
      inferGroup({
        punting: { punts: 50, yds: 2000, long: 60, in20: 10, tb: 3 },
      }),
    ).toBe("P");
    expect(
      inferGroup({
        kicking: { fgm: 10, fga: 12, long: 50, xpm: 30, xpa: 30, pts: 60 },
      }),
    ).toBe("K");
    expect(inferGroup({ interceptions: { int: 2, yds: 10, td: 0 } })).toBe("DEF");
    expect(inferGroup({ puntReturns: { ret: 4, yds: 30, td: 0, long: 12 } })).toBeNull();
    expect(inferGroup({})).toBeNull();
    // A trick-play pass does not make a receiver a quarterback.
    expect(
      inferGroup({
        passing: { cmp: 1, att: 1, yds: 30, td: 1, int: 0 },
        receiving,
      }),
    ).toBe("REC");
  });
  test("roster summaries show a player's headline production", () => {
    expect(
      productionSummary({
        passing,
        rushing: { att: 90, yds: 276, td: 7, long: 21 },
      }),
    ).toEqual([
      { label: "Pass yds", value: "3,535" },
      { label: "Rush yds", value: "276" },
    ]);
    expect(productionSummary({})).toEqual([]);
  });
});

describe("seasons and links", () => {
  test("a season is named for the year it starts and rolls over in August", () => {
    expect(currentCfbSeason(new Date("2026-11-24T00:00:00Z"))).toBe(2026);
    expect(currentCfbSeason(new Date("2027-01-20T00:00:00Z"))).toBe(2026);
    expect(currentCfbSeason(new Date("2027-07-31T23:59:59Z"))).toBe(2026);
    expect(currentCfbSeason(new Date("2027-08-01T00:00:00Z"))).toBe(2027);
    const now = new Date("2026-11-24T00:00:00Z");
    expect(isCfbSeason(MIN_CFB_SEASON, now)).toBe(true);
    for (const season of [MIN_CFB_SEASON - 1, 2027, 2025.5, "2025", null])
      expect(isCfbSeason(season, now)).toBe(false);
  });
  test("the season query parameter is validated before any data is read", () => {
    const now = new Date("2026-11-24T00:00:00Z");
    expect(cfbSeasonValue(undefined, now)).toBeUndefined();
    expect(cfbSeasonValue("2025", now)).toBe(2025);
    for (const value of ["2003", "2027", "25", "2025.0", "", ["2025", "2024"]])
      expect(() => cfbSeasonValue(value, now)).toThrow();
  });
  test("links, ids, records and timestamps", () => {
    expect(cfbTeamHref("84", 2025)).toBe("/college/teams/84?season=2025");
    expect(cfbPlayerHref("4837248", 2025)).toBe("/college/players/4837248?season=2025");
    expect(isCfbId("84")).toBe(true);
    for (const id of ["", "8a", "-1", "1".repeat(13), "../x"]) expect(isCfbId(id)).toBe(false);
    expect(recordText({ wins: 16, losses: 0, ties: 0 })).toBe("16-0");
    expect(recordText({ wins: 9, losses: 3, ties: 1 })).toBe("9-3-1");
    expect(recordOrDash({ wins: 0, losses: 0, ties: 0 })).toBe("—");
    expect(retrievedText(Date.UTC(2026, 10, 24, 11, 30))).toBe("2026-11-24 11:30 UTC");
    expect(cfbTeamStyle({ color: "990000", alternateColor: null })).toEqual({
      "--team-color": "#990000",
      "--team-secondary": "#990000",
    } as never);
    expect(cfbTeamStyle({ color: "not-a-colour" })).toEqual({});
  });
});
