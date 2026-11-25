/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api } from "../_generated/api";
import { cfbFixture, rankingsPage } from "../../__tests__/fixtures/cfb-season";
import { modelPoll, modelSeason } from "../cfb/model";
import { publishModel } from "../cfb/publish";
import { REFRESH_PENDING_MS } from "./read";

const modules = import.meta.glob([
  "/convex/**/*.ts",
  "/convex/_generated/*.js",
  "!/convex/**/*.test.ts",
  "!/convex/cfb/acquire.ts",
  "!/convex/cfb/ingest.ts",
]);
const makeTest = () => convexTest(schema, modules);
type Test = ReturnType<typeof makeTest>;

const NOW = new Date("2026-01-20T12:00:00Z").getTime();
const DAY = 86_400_000;
// Game 1001 of the fixture season is final.
const GAME = { league: "cfb" as const, id: "1001" };
const data = {
  winProbability: [
    { period: 1, clock: "15:00", home: 0.6, homeScore: 0, awayScore: 0, text: null },
    { period: 4, clock: "0:00", home: 1, homeScore: 30, awayScore: 10, text: null },
  ],
  lines: [],
};

async function publish(t: Test) {
  await publishModel(
    { runMutation: t.mutation as never },
    modelSeason(cfbFixture({ poll: modelPoll(rankingsPage) })),
    false,
  );
}
function store(
  t: Test,
  fields: { final: boolean; fetchedAt: number; refreshRequestedAt?: number },
) {
  return t.run((ctx) =>
    ctx.db.insert("gameInsights", {
      league: "cfb",
      gameId: GAME.id,
      espnId: GAME.id,
      data,
      ...fields,
    }),
  );
}
/** Background ESPN reads queued so far (publishing queues work of its own). */
const scheduled = async (t: Test) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
    (job) => job.name === "insights/fetch:refresh",
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});
afterEach(() => vi.useRealTimers());

describe("insights read path", () => {
  test("an unpublished game is null, and refreshing it queues nothing", async () => {
    const t = makeTest();
    await publish(t);
    expect(await t.query(api.insights.read.game, { league: "cfb", id: "999999" })).toBeNull();
    expect(await t.query(api.insights.read.game, { league: "cfb", id: "x".repeat(33) })).toBeNull();
    await t.mutation(api.insights.read.refresh, { league: "cfb", id: "999999" });
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("a game never read has nothing stored; the page must fetch it", async () => {
    const t = makeTest();
    await publish(t);
    expect(await t.query(api.insights.read.game, GAME)).toEqual({ final: true, stored: null });
    await t.mutation(api.insights.read.refresh, GAME);
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("a stored game is answered from storage without a refresh while fresh", async () => {
    const t = makeTest();
    await publish(t);
    await store(t, { final: true, fetchedAt: NOW - DAY });
    expect(await t.query(api.insights.read.game, GAME)).toEqual({
      final: true,
      stored: { final: true, fetchedAt: NOW - DAY, data },
    });
    await t.mutation(api.insights.read.refresh, GAME);
    expect(await scheduled(t)).toHaveLength(0);
  });

  test("a stale game queues one background read until it lands or lapses", async () => {
    const t = makeTest();
    await publish(t);
    // Read while the game was in progress; it has since finished.
    await store(t, { final: false, fetchedAt: NOW - 60_000 });
    await t.mutation(api.insights.read.refresh, GAME);
    await t.mutation(api.insights.read.refresh, GAME);
    let jobs = await scheduled(t);
    expect(jobs).toHaveLength(1);
    expect(jobs[0].args).toEqual([GAME]);
    const doc = await t.run((ctx) => ctx.db.query("gameInsights").unique());
    expect(doc?.refreshRequestedAt).toBeGreaterThanOrEqual(NOW);

    vi.setSystemTime(NOW + REFRESH_PENDING_MS + 1);
    await t.mutation(api.insights.read.refresh, GAME);
    jobs = await scheduled(t);
    expect(jobs).toHaveLength(2);
  });
});
