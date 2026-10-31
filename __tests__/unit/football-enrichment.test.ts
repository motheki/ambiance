import { expect, test } from "bun:test";
import { collectSeasonStats } from "../../src/lib/football/enrich";
import { createEspnClient } from "../../src/lib/football/espn";
import { parseSummary, keyedMetrics } from "../../src/lib/football/parse";
import { collectBatch } from "../../src/lib/football/ingest";
import { page, summary } from "../fixtures/football";
function source(bodies: unknown[]) {
  let time = 0;
  return createEspnClient({
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
    deadline: 100000,
    fetch: async () => Response.json(bodies.shift()),
  });
}
test("athlete enrichment is bounded and preserves source provenance", async () => {
  const document = {
    splits: {
      categories: [
        {
          name: "passing",
          stats: [
            {
              name: "passingYards",
              displayName: "Passing yards",
              value: 200,
              displayValue: "200",
            },
          ],
        },
      ],
    },
  };
  const c = source([document, document]);
  const rows = await collectSeasonStats(c, 2025, 2, ["1", "1", "2", "3"]);
  expect(rows).toHaveLength(2);
  expect(c.requestCount).toBe(2);
  expect(rows[0].url).toContain("/seasons/2025/types/2/athletes/1/statistics");
  expect(rows[0].metrics[0].value).toBe(200);
});
test("empty boxscore with zero-zero final is unverified rather than a fabricated tie", () => {
  const s = summary();
  s.header.competitions[0].competitors.forEach((c) => {
    c.score = "0";
  });
  s.boxscore.players = [];
  const g = parseSummary(s, 2025, 2, "401");
  expect(g.game.homeScore).toBeNull();
  expect(g.game.awayScore).toBeNull();
  expect(g.validations.some((v) => v.code === "FINAL_SCORE_UNVERIFIED")).toBe(
    true,
  );
});
test("scheduled placeholder scores are unknown, not zero-zero results", () => {
  const s = summary();
  s.header.competitions[0].status.type.completed = false;
  const g = parseSummary(s, 2025, 2, "401");
  expect(g.game.homeScore).toBeNull();
  expect(g.game.awayScore).toBeNull();
  expect(g.game.completed).toBe(false);
});
test("composite kicking metrics split without summing percentage or longest", () => {
  const metrics = keyedMetrics(
    "kicking",
    ["fieldGoalsMade/fieldGoalAttempts", "extraPointsMade/extraPointAttempts"],
    [],
    ["2/3", "4/4"],
  );
  expect(metrics.find((m) => m.key === "fieldGoalsMade")?.value).toBe(2);
  expect(metrics.find((m) => m.key === "extraPointAttempts")?.value).toBe(4);
});
test("changed event index restarts the cursor, never silently skips added IDs", async () => {
  const c = source([page(["401", "402"]), summary("401")]);
  const b = await collectBatch(c, 2025, 2, 1, {
    season: 2025,
    seasonType: 2,
    indexHash: "old",
    nextOffset: 1,
    complete: false,
  });
  expect(b.games[0].game.id).toBe("401");
  expect(b.validations.some((v) => v.code === "INDEX_CHANGED")).toBe(true);
});
test("recent refresh and backlog share max-games without advancing over unscanned IDs", async () => {
  const c = source([
    page(["401", "402", "403"]),
    { events: [{ id: "403", date: "2025-09-04" }] },
    summary("403"),
    summary("401"),
  ]);
  const b = await collectBatch(c, 2025, 2, 2, undefined, {
    recent: true,
    now: () => Date.UTC(2026, 9, 31),
  });
  expect(b.games.map((g) => g.game.id)).toEqual(["403", "401"]);
  expect(b.checkpoint.nextOffset).toBe(1);
  expect(b.checkpoint.complete).toBe(false);
});
