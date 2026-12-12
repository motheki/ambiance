import { describe, expect, test } from "vite-plus/test";
import {
  MAX_POINTS,
  insightTtl,
  modelInsight,
  modelLines,
  modelWinProbability,
  oddsNumber,
  scoreboardDay,
} from "../../../convex/insights/model";

const summary = {
  drives: {
    previous: [
      {
        plays: [
          {
            id: "11",
            period: { number: 1 },
            clock: { displayValue: "15:00" },
            homeScore: 0,
            awayScore: 0,
            text: "Kickoff",
          },
          {
            id: "12",
            period: { number: 1 },
            clock: { displayValue: "9:12" },
            homeScore: 7,
            awayScore: 0,
            text: "Touchdown",
          },
        ],
      },
    ],
  },
  winprobability: [
    { homeWinPercentage: 0.61873, playId: "10" },
    { homeWinPercentage: 0.6, playId: "11" },
    { homeWinPercentage: 0.72, playId: "12" },
    { homeWinPercentage: 1.5, playId: "13" },
    { homeWinPercentage: 0.7, playId: "missing" },
  ],
  pickcenter: [
    {
      provider: { name: "DraftKings" },
      details: "UGA -16.5",
      spread: 16.5,
      overUnder: 51.5,
      homeTeamOdds: { moneyLine: 550 },
      awayTeamOdds: { moneyLine: -800 },
    },
  ],
};
const coreOdds = {
  items: [
    {
      provider: { name: "ESPN BET" },
      details: "KC -4.5",
      spread: -4.5,
      overUnder: 49.5,
      homeTeamOdds: {
        moneyLine: -230,
        open: {
          pointSpread: { american: "-3.5" },
          moneyLine: { american: "-175" },
        },
      },
      awayTeamOdds: {
        moneyLine: 195,
        open: { moneyLine: { american: "+150" } },
      },
      open: { total: { american: "50.5" } },
    },
    {
      provider: { name: "ESPN Bet - Live Odds" },
      details: "KC -5.5",
      spread: -5.5,
    },
    { provider: { name: "ESPN BET" }, details: "duplicate", spread: -9 },
    { provider: { name: "Empty book" } },
  ],
};

describe("win probability", () => {
  test("joins plays, keeps the last known state, and drops invalid values", () => {
    const points = modelWinProbability(summary);
    expect(points).toHaveLength(4);
    expect(points[0]).toMatchObject({ period: null, home: 0.6187, text: null });
    expect(points[2]).toMatchObject({
      period: 1,
      clock: "9:12",
      homeScore: 7,
      home: 0.72,
    });
    // An unknown play keeps the previous play's state.
    expect(points[3]).toMatchObject({
      period: 1,
      clock: "9:12",
      homeScore: 7,
      text: null,
    });
  });
  test("thins long games to the point budget, keeping both ends", () => {
    const long = {
      winprobability: Array.from({ length: 1000 }, (_, i) => ({
        homeWinPercentage: i / 1000,
        playId: String(i),
      })),
    };
    const points = modelWinProbability(long);
    expect(points).toHaveLength(MAX_POINTS);
    expect(points[0].home).toBe(0);
    expect(points.at(-1)!.home).toBe(0.999);
  });
});

describe("betting lines", () => {
  test("reads the core odds feed: open and close, one row per book, no live market", () => {
    const [line, ...rest] = modelLines(coreOdds);
    expect(rest).toHaveLength(0);
    expect(line).toEqual({
      provider: "ESPN BET",
      details: "KC -4.5",
      spread: -4.5,
      total: 49.5,
      homeMoneyline: -230,
      awayMoneyline: 195,
      openSpread: -3.5,
      openTotal: 50.5,
      openHomeMoneyline: -175,
      openAwayMoneyline: 150,
    });
  });
  test("falls back to a summary's pickcenter and merges books", () => {
    const insight = modelInsight(summary, coreOdds)!;
    expect(insight.lines.map((l) => l.provider)).toEqual(["ESPN BET", "DraftKings"]);
    expect(insight.lines[1]).toMatchObject({
      spread: 16.5,
      homeMoneyline: 550,
      openSpread: null,
    });
  });
  test("odds strings parse; anything else is unknown", () => {
    expect(oddsNumber("+150")).toBe(150);
    expect(oddsNumber("o47.5")).toBe(47.5);
    expect(oddsNumber("EVEN")).toBe(100);
    expect(oddsNumber("OFF")).toBeNull();
    expect(oddsNumber(Number.NaN)).toBeNull();
  });
  test("a game ESPN knows nothing about has no insight", () => {
    expect(modelInsight({}, null)).toBeNull();
    expect(modelInsight(null, { items: [] })).toBeNull();
  });
});

test("scoreboard days are Eastern calendar days", () => {
  expect(scoreboardDay("2026-11-26T01:00:00Z")).toBe("20261125");
  expect(scoreboardDay("2026-11-26")).toBe("20261126");
  expect(scoreboardDay("not a date")).toBeNull();
});

test("finished games are re-read rarely, upcoming ones often", () => {
  expect(insightTtl(true, true)).toBeGreaterThan(insightTtl(true, false));
  expect(insightTtl(false, true)).toBeLessThan(insightTtl(false, false));
  expect(insightTtl(false, false)).toBeLessThan(insightTtl(true, false));
});
