import { describe, expect, test } from "vite-plus/test";
import { isPlayerSearchResult } from "../../src/lib/nfl-contracts";

const player = {
  id: "roster-0123456789abcdef0123",
  name: "Historical player",
  position: "G",
  season: 1920,
  team: "historical-P-P",
  height: null,
  college: null,
  headshot: null,
  status: null,
  jersey: null,
  weight: null,
  games: null,
  passingYards: null,
  passingTds: null,
  interceptions: null,
  rushingYards: null,
  rushingTds: null,
  receivingYards: null,
  receivingTds: null,
  receptions: null,
  targets: null,
  fantasyPoints: null,
  rating: null,
};
const response = { players: [player], total: 1, hasMore: false };
describe("search response boundary", () => {
  test("accepts explicit unknown history and valid optional position summaries", () => {
    expect(isPlayerSearchResult(response)).toBe(true);
    expect(
      isPlayerSearchResult({
        ...response,
        players: [
          {
            ...player,
            summaryMetrics: [
              {
                category: "snaps",
                key: "offenseSnaps",
                label: "Offensive snaps",
                value: 0,
                displayValue: "0",
              },
            ],
          },
        ],
      }),
    ).toBe(true);
  });
  test("rejects malformed rows and summaries before rendering", () => {
    for (const row of [
      null,
      {},
      { ...player, name: {} },
      { ...player, games: NaN },
      { ...player, summaryMetrics: "invalid" },
      { ...player, summaryMetrics: [null] },
      {
        ...player,
        summaryMetrics: [
          {
            category: "snaps",
            key: "offenseSnaps",
            label: "Snaps",
            value: Infinity,
            displayValue: null,
          },
        ],
      },
    ]) {
      expect(isPlayerSearchResult({ ...response, players: [row] })).toBe(false);
    }
    expect(isPlayerSearchResult({ ...response, total: -1 })).toBe(false);
    expect(
      isPlayerSearchResult({
        ...response,
        players: Array(101).fill(player),
        total: 101,
      }),
    ).toBe(false);
  });
});
