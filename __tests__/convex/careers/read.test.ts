import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";
import { convexTest } from "convex-test";
import { convexModules } from "../modules";
import { fetchMock } from "../fetch-mock";
import schema from "../../../convex/schema";
import { api } from "../../../convex/_generated/api";
import type { SeasonInput } from "../../../convex/nflverse/model";
import { runRefresh } from "../../../convex/nflverse/refresh_runner";
import { CAREER_VERSION } from "../../../convex/careers/model";
import { READS_PER_WINDOW } from "../../../convex/careers/store";
import { MISSING_PAGE, careerPage, headshotUrl } from "../../fixtures/career-page";

const modules = convexModules();
const makeTest = () => convexTest(schema, modules);
type Test = ReturnType<typeof makeTest>;

const PASSER = "roster-" + "a".repeat(20);
const MODERN = "roster-" + "b".repeat(20);
const FACELESS = "roster-" + "c".repeat(20);
const NOW = "2026-11-01T00:00:00Z";

/** A season with rosters only, as every season before 1993 is published. */
function season(year: number, players: { id: string; headshot?: string }[]): SeasonInput {
  return {
    season: year,
    retrievedAt: NOW,
    teams: [{ team_abbr: "KC", team_name: "Kansas City Chiefs" }],
    players: [],
    rosters: players.map(({ id, headshot }) => ({
      season: String(year),
      team: "KC",
      position: "QB",
      full_name: "Synthetic Passer",
      source_record_id: id,
      ...(headshot ? { headshot_url: headshot } : {}),
    })),
    schedules: [],
    playerStats: [],
    teamStats: [],
    sources: [
      {
        name: "nflverse",
        url: `https://example.org/${year}.parquet`,
        retrievedAt: NOW,
        rows: 1,
        license: "CC-BY-4.0",
      },
    ],
  };
}
async function publish(t: Test, source: SeasonInput) {
  const context = {
    runMutation: t.mutation,
    runQuery: t.query,
  } as unknown as Parameters<typeof runRefresh>[0];
  await runRefresh(context, source.season, async () => source, {
    retention: { currentSeason: 2026, completedSeasons: 2 },
  });
}
async function publishCareer(t: Test) {
  for (const year of [1965, 1966, 1967])
    await publish(t, season(year, [{ id: PASSER, headshot: headshotUrl() }, { id: FACELESS }]));
  await publish(t, season(1995, [{ id: MODERN, headshot: headshotUrl() }]));
}

const realFetch = globalThis.fetch;
/** Serve career pages by address; anything else is a failed request. */
function serve(pages: Record<string, string | number>) {
  const fetched = fetchMock();
  fetched.mockImplementation(async (input) => {
    const url = String(input);
    const slug = /^https:\/\/www\.nfl\.com\/players\/([a-z0-9-]+)\/stats\/career$/.exec(url)?.[1];
    const page = slug === undefined ? 404 : (pages[slug] ?? MISSING_PAGE);
    const response =
      typeof page === "number" ? new Response("", { status: page }) : new Response(page);
    Object.defineProperty(response, "url", { value: url });
    return response;
  });
  globalThis.fetch = fetched;
  return fetched;
}
const profile = (t: Test, id = PASSER, year?: number) =>
  t.query(api.football.playerProfile, { id, ...(year ? { season: year } : {}) });
const stored = (t: Test) => t.run((ctx) => ctx.db.query("playerCareers").collect());

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = realFetch;
});

describe("career records", () => {
  test("a roster-only career is filled from the player's own page, once", async () => {
    const t = makeTest();
    await publishCareer(t);
    const before = await profile(t);
    expect(before).toMatchObject({ careerRecord: "unread", careerMetrics: [] });
    expect(before?.player).toMatchObject({ season: 1967, games: null, passingYards: null });

    const fetched = serve({ "synthetic-passer": careerPage("Synthetic Passer") });
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(1);

    const after = await profile(t, PASSER, 1966);
    expect(after?.careerRecord).toBeUndefined();
    expect(after?.player).toMatchObject({ season: 1966, games: 14, passingYards: 2257 });
    expect(after?.seasonStats.map((row) => [row.season, row.games, row.passingYards])).toEqual([
      // The record has no line for 1967: that season stays unknown.
      [1967, null, null],
      [1966, 14, 2257],
      [1965, 12, 1500],
    ]);
    const value = (metrics: { key: string; value: number | null }[], key: string) =>
      metrics.find((m) => m.key === key)?.value;
    expect(value(after!.metrics, "passingTouchdowns")).toBe(14);
    expect(value(after!.metrics, "passerRating")).toBeCloseTo(105, 0);
    expect(value(after!.careerMetrics, "passingYards")).toBe(3757);
    expect(value(after!.careerMetrics, "sacksTaken")).toBe(26);
    expect(after?.sources.map((source) => source.name)).toEqual(["nflverse", "NFL.com"]);
    // A season the record does not cover shows no statistics, and says so.
    expect((await profile(t))?.metrics.every((m) => m.value === null)).toBe(true);

    // Read once: a second request costs nothing upstream.
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(false);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(await stored(t)).toMatchObject([
      { playerId: PASSER, slug: "synthetic-passer", version: CAREER_VERSION },
    ]);
  });

  test("a namesake's page is passed over for the numbered one that is theirs", async () => {
    const t = makeTest();
    await publishCareer(t);
    const fetched = serve({
      "synthetic-passer": careerPage("Synthetic Passer", undefined, "otherhead00002"),
      "synthetic-passer-2": careerPage("Synthetic Passer"),
    });
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(await stored(t)).toMatchObject([{ slug: "synthetic-passer-2" }]);
    expect((await profile(t, PASSER, 1965))?.player.games).toBe(12);
  });

  test("no provable page is an answer too: stored, shown as unknown, not asked again", async () => {
    const t = makeTest();
    await publishCareer(t);
    const fetched = serve({
      "synthetic-passer": careerPage("Synthetic Passer", undefined, "otherhead00002"),
    });
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(true);
    // The first address is a namesake; the second does not exist, so none later does.
    expect(fetched).toHaveBeenCalledTimes(2);
    expect(await stored(t)).toMatchObject([{ playerId: PASSER, slug: null, lines: [] }]);
    const shown = await profile(t);
    expect(shown?.careerRecord).toBeUndefined();
    expect(shown?.player.games).toBeNull();
    expect(shown?.sources.map((source) => source.name)).toEqual(["nflverse"]);
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(false);
    expect(fetched).toHaveBeenCalledTimes(2);
  });

  test("a failed read stores nothing, so a later visit asks again", async () => {
    const t = makeTest();
    await publishCareer(t);
    const failing = serve({ "synthetic-passer": 503 });
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(false);
    expect(failing).toHaveBeenCalledTimes(1);
    expect(await stored(t)).toEqual([]);
    expect((await profile(t))?.careerRecord).toBe("unread");

    serve({ "synthetic-passer": careerPage("Synthetic Passer") });
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(true);
  });

  test("upstream requests are metered over every player", async () => {
    const t = makeTest();
    await publishCareer(t);
    await t.run((ctx) =>
      ctx.db.insert("careerReads", { windowStart: Date.now(), count: READS_PER_WINDOW }),
    );
    const fetched = serve({ "synthetic-passer": careerPage("Synthetic Passer") });
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(false);
    expect(fetched).not.toHaveBeenCalled();
    expect(await stored(t)).toEqual([]);

    vi.advanceTimersByTime(61_000);
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(await t.run((ctx) => ctx.db.query("careerReads").collect())).toMatchObject([
      { count: 1 },
    ]);
  });

  test("only a published player with a season to fill and a headshot is ever read", async () => {
    const t = makeTest();
    await publishCareer(t);
    const fetched = serve({ "synthetic-passer": careerPage("Synthetic Passer") });
    for (const id of [MODERN, FACELESS, "roster-" + "f".repeat(20), "not an id", "x".repeat(64)])
      expect(await t.action(api.careers.fetch.player, { id })).toBe(false);
    expect(fetched).not.toHaveBeenCalled();
    // Neither a season with box scores of its own nor a player no page could
    // be proven for ever waits on a career record.
    expect((await profile(t, MODERN))?.careerRecord).toBeUndefined();
    expect((await profile(t, FACELESS))?.careerRecord).toBeUndefined();
  });

  test("a record stored under older rules is read again", async () => {
    const t = makeTest();
    await publishCareer(t);
    await t.run((ctx) =>
      ctx.db.insert("playerCareers", {
        playerId: PASSER,
        version: CAREER_VERSION - 1,
        fetchedAt: 0,
        slug: null,
        lines: [],
      }),
    );
    expect((await profile(t))?.careerRecord).toBe("unread");
    serve({ "synthetic-passer": careerPage("Synthetic Passer") });
    expect(await t.action(api.careers.fetch.player, { id: PASSER })).toBe(true);
    expect(await stored(t)).toMatchObject([{ slug: "synthetic-passer", version: CAREER_VERSION }]);
  });
});
