import { afterEach, expect, test, vi } from "vite-plus/test";
import { convexTest } from "convex-test";
import { convexModules } from "./modules";
import { getFunctionName, type FunctionReference } from "convex/server";
import type { Doc, Id } from "../../convex/_generated/dataModel";
import * as football from "../../convex/football";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import type { QueryCtx } from "../../convex/_generated/server";
import { ask } from "../../convex/questions";
import { activeSeason, Snapshot } from "../../convex/read";
import * as c from "../../convex/compact";
import { compactName } from "../../src/lib/convex-model";
import { buildSeason, type SeasonInput } from "../../convex/nflverse/model";
import { compactProjection } from "../../convex/nflverse/compact_projection";
import { storedContentObject, nativeBytes } from "../../convex/content_codec";
import { emptyCounts } from "../../convex/native";

const modules = convexModules();
const makeTest = () =>
  convexTest({
    schema,
    modules,
    transactionLimits: { bytesRead: 8 * 1024 ** 2 },
  });
type Test = ReturnType<typeof makeTest>;
const id = "00-0019596";
const now = "2026-11-13T00:00:00Z";
afterEach(() => vi.restoreAllMocks());

function fixture(season: number, count = 320): SeasonInput {
  const rosters = Array.from({ length: count }, (_, i) => ({
    gsis_id: `00-${String(100000 + i).padStart(7, "0")}`,
    season: String(season),
    team: "NE",
    position: "WR",
    full_name: i < 80 ? `Tom Historical ${i}` : i < 160 ? `Other Brady ${i}` : `Other Player ${i}`,
  }));
  if (season >= 2000 && season <= 2022)
    rosters.push({
      gsis_id: id,
      season: String(season),
      team: "NE",
      position: "QB",
      full_name: "Tom Brady",
    });
  return {
    season,
    retrievedAt: now,
    teams: [
      { team_abbr: "NE", team_name: "New England Patriots" },
      { team_abbr: "BUF", team_name: "Buffalo Bills" },
    ],
    players: rosters,
    rosters,
    schedules: [
      {
        game_id: `${season}_01_NE_BUF`,
        season: String(season),
        week: "1",
        game_type: "REG",
        away_team: "NE",
        home_team: "BUF",
        gameday: `${season}-09-08`,
        away_score: "20",
        home_score: "0",
      },
    ],
    playerStats:
      season >= 2000 && season <= 2022
        ? [
            {
              player_id: id,
              season: String(season),
              week: "1",
              season_type: "REG",
              team: "NE",
              passing_yards: "200",
              completions: "10",
              attempts: "20",
            },
          ]
        : [],
    teamStats: [],
    sources: [
      {
        name: "fixture",
        url: `https://example.org/${season}.parquet`,
        retrievedAt: now,
        rows: rosters.length,
        license: "CC-BY-4.0",
      },
    ],
  };
}
async function seed(t: Test, input: SeasonInput) {
  const plan = await compactProjection(buildSeason(input), true);
  // Exactly the publication encoding: hashed indexes, grouped details, Bloom,
  // compressed matches/names/totals, and bounded list pages. No fake manifests.
  const objects = plan.objects.map(storedContentObject);
  await t.run(async (ctx) => {
    const generation = await ctx.db.insert("footballGenerations", {
      season: input.season,
      state: "active",
      startedAt: now,
      finishedAt: now,
      error: null,
      metadata: plan.metadata,
      expected: null,
      counts: emptyCounts(),
      nextBatch: 0,
      availableMetrics: c.metricAvailability(plan.objects, input.season),
      sourceFingerprint: plan.fingerprint,
      root: plan.root,
      cursorSecret: "fixture-secret",
    });
    await ctx.db.insert("footballSeasons", {
      season: input.season,
      active: generation,
      pending: null,
    });
    for (const object of objects)
      await ctx.db.insert("footballContent", {
        ...object,
        generation,
        season: input.season,
        estimatedBytes: nativeBytes(object),
      });
  });
}

// Real compressed content with O(1) indexed DB seams avoids convex-test's large
// fixture table-scan overhead. Only DB transport is substituted: all public
// handlers, manifests, Bloom checks, codecs, checksums, hashes and budgets run.
function indexedHistory() {
  const pointers = new Map<number, { season: number; active: string; pending: null }>();
  const generations = new Map<string, Doc<"footballGenerations">>();
  const content = new Map<string, Doc<"footballContent">>();
  let sequence = 0;
  async function add(input: SeasonInput) {
    const plan = await compactProjection(buildSeason(input), true);
    const generation = `generation-${input.season}` as Id<"footballGenerations">;
    pointers.set(input.season, {
      season: input.season,
      active: generation,
      pending: null,
    });
    generations.set(generation, {
      _id: generation,
      _creationTime: sequence++,
      season: input.season,
      state: "active",
      startedAt: now,
      finishedAt: now,
      error: null,
      metadata: plan.metadata,
      expected: null,
      counts: emptyCounts(),
      nextBatch: 0,
      availableMetrics: c.metricAvailability(plan.objects, input.season),
      sourceFingerprint: plan.fingerprint,
      root: plan.root,
      cursorSecret: "fixture-secret",
    });
    for (const logical of plan.objects) {
      const object = storedContentObject(logical);
      content.set(`${input.season}/${object.hash}`, {
        ...object,
        _id: `content-${sequence}` as Id<"footballContent">,
        _creationTime: sequence++,
        season: input.season,
        generation,
        estimatedBytes: nativeBytes(object),
      });
    }
  }
  const query = (async (fn: unknown, args: Record<string, unknown> = {}) => {
    let bytesRead = 0;
    function charge<T>(value: T): T {
      if (value !== null) bytesRead += nativeBytes(value);
      if (bytesRead > 8 * 1024 ** 2) throw new Error("Read too much data");
      return value;
    }
    const ctx = {
      db: {
        get: async (id: string) => charge(generations.get(id) ?? null),
        query: (table: string) => ({
          // The catalog publication keeps: one document listing every season.
          first: async () => {
            expect(table).toBe("footballCatalog");
            return charge({
              seasons: [...pointers.values()]
                .sort((a, b) => b.season - a.season)
                .flatMap(({ season, active }) => (active ? [{ season, active }] : [])),
            });
          },
          withIndex: (index: string, range?: (q: unknown) => void) => {
            expect(index).toBe(
              table === "footballSeasons"
                ? "by_season"
                : table === "searchEntries"
                  ? "by_entity"
                  : "by_season_and_hash",
            );
            const fields = new Map<string, unknown>();
            const q = {
              eq: (key: string, value: unknown) => {
                fields.set(key, value);
                return q;
              },
            };
            range?.(q);
            return {
              unique: async () =>
                charge(
                  // No typeahead entry: profiles hydrate every season, as before.
                  table === "searchEntries"
                    ? null
                    : table === "footballSeasons"
                      ? (pointers.get(Number(fields.get("season"))) ?? null)
                      : (content.get(`${fields.get("season")}/${fields.get("hash")}`) ?? null),
                ),
              order: (direction: string) => {
                expect(table).toBe("footballSeasons");
                expect(direction).toBe("desc");
                return {
                  take: async (limit: number) =>
                    [...pointers.values()]
                      .sort((a, b) => b.season - a.season)
                      .slice(0, limit)
                      .map(charge),
                };
              },
            };
          },
        }),
      },
      meta: {
        getTransactionMetrics: async () => ({ bytesRead: { used: bytesRead } }),
      },
    } as unknown as QueryCtx;
    if (typeof fn === "function") return fn(ctx);
    const handlers: Record<string, unknown> = {
      "questions:ask": ask,
      ...Object.fromEntries(Object.entries(football).map(([name, fn]) => [`football:${name}`, fn])),
    };
    const handler = handlers[getFunctionName(fn as FunctionReference<"query">)] as {
      _handler: (ctx: QueryCtx, args: Record<string, unknown>) => Promise<unknown>;
    };
    return handler._handler(ctx, args);
  }) as Test["query"];
  return { query, add };
}

// The prior selector, preserved as a test oracle and amplification measurement.
async function prefixNames(this: Snapshot, query: string): Promise<c.SearchItem[]> {
  const compact = compactName(query);
  const ids = new Set<string>();
  for (const gram of new Set([query.slice(0, 3), compact.slice(0, 3)].filter(Boolean))) {
    const page = await this.get(`matches/${c.shard(gram)}`);
    if (!page) continue;
    if (page.kind !== "matches") throw new Error("INVALID_SEARCH_LIST");
    const group = page.groups.find((g) => g.gram === gram);
    if ((group?.count ?? 0) > 1000) throw new Error("QUERY_TOO_BROAD");
    for (const id of group?.ids ?? []) ids.add(id);
  }
  if (ids.size > 1000) throw new Error("QUERY_TOO_BROAD");
  const result: c.SearchItem[] = [];
  for (const bucket of new Set([...ids].map(c.shard))) {
    const page = await this.get(`names/${bucket}`);
    if (page?.kind === "search")
      result.push(
        ...page.items.filter(
          (p) =>
            ids.has(p.id) &&
            (p.folded.includes(query) || (!!compact && p.compact.includes(compact))),
        ),
      );
  }
  return result;
}
async function measured(t: Pick<Test, "query">, question: string, legacy = false) {
  const counts = {
    contentReads: 0,
    decodedBytes: 0,
    storedBytes: 0,
    namePages: 0,
    detailPages: 0,
    teamPages: 0,
  };
  const hash = Snapshot.prototype.hash;
  const fetched = new WeakMap<Snapshot, Set<string>>();
  const spy = vi.spyOn(Snapshot.prototype, "hash").mockImplementation(async function (
    this: Snapshot,
    value,
  ) {
    const seen = fetched.get(this) ?? new Set<string>();
    fetched.set(this, seen);
    const data = await hash.call(this, value);
    if (!seen.has(value)) {
      seen.add(value);
      counts.contentReads++;
      counts.decodedBytes += nativeBytes(data);
      if (data.kind === "search") counts.namePages++;
      if (data.kind === "details" || data.kind === "player") counts.detailPages++;
      if (data.kind === "team") counts.teamPages++;
    }
    return data;
  });
  const old = legacy ? vi.spyOn(Snapshot.prototype, "names").mockImplementation(prefixNames) : null;
  const start = performance.now();
  try {
    const response = await t.query(async (ctx) => {
      const result = await (
        ask as unknown as {
          _handler: (ctx: QueryCtx, args: { question: string }) => Promise<unknown>;
        }
      )._handler(ctx, { question });
      counts.storedBytes = (await ctx.meta.getTransactionMetrics()).bytesRead.used;
      return result;
    });
    return {
      response,
      ...counts,
      ms: Math.round(performance.now() - start),
      error: null,
    };
  } catch (error) {
    return {
      response: null,
      ...counts,
      ms: Math.round(performance.now() - start),
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    old?.mockRestore();
    spy.mockRestore();
  }
}

test("107 compressed seasons: career resolution avoids first-name fanout without changing recorded facts", async () => {
  const t = indexedHistory();
  for (let season = 1920; season <= 2026; season++) await t.add(fixture(season));
  const before = await measured(t, "Tom Brady career passing yards", true);
  const after = await measured(t, "Tom Brady career passing yards");
  console.log(
    "career amplification",
    JSON.stringify({
      before: { ...before, response: undefined },
      after: { ...after, response: undefined },
    }),
  );
  expect(after.error).toBeNull();
  expect(after.response).toMatchObject({
    kind: "statistics",
    season: 2022,
    rows: [{ playerId: id, value: 4600, rank: 1 }],
  });
  expect(after.namePages).toBe(23);
  expect(after.detailPages).toBe(0);
  expect(after.teamPages).toBe(1);
  expect(after.contentReads).toBeLessThan(900);
  expect(after.decodedBytes).toBeLessThan(8 * 1024 ** 2);
  expect(after.storedBytes).toBeLessThan(8 * 1024 ** 2);
  expect(before.namePages).toBeGreaterThan(after.namePages * 10);
  if (!before.error) expect(after.response).toEqual(before.response);
  else expect(before.error).toMatch(/read budget|Read too much data/);
  const career = await t.query(api.questions.ask, {
    question: "Tom Brady career completion percentage",
  });
  expect(career.rows[0].value).toBe(50);
  expect(career.sources).toHaveLength(107);
  const perGame = await t.query(api.questions.ask, {
    question: "Tom Brady career passing yards per game",
  });
  expect(perGame.rows[0].value).toBe(200);
  const profile = await t.query(api.football.playerProfile, {
    id,
    season: 2016,
  });
  expect(profile?.seasons).toHaveLength(23);
  expect(profile?.careerMetrics.find((m) => m.key === "passingYards")?.value).toBe(4600);
  const team = await t.query(api.football.teamProfile, {
    id: "NE",
    season: 2016,
  });
  // From the 1970 merger the season-aware crosswalk joins the franchise's
  // seasons; before it, source-season IDs must NOT merge into modern NE.
  expect(team?.seasons).toEqual(Array.from({ length: 57 }, (_, i) => 2026 - i));
  expect(team?.season).toBe(2016);
  const historical = await t.query(api.football.teamProfile, {
    id: "historical-1969-NE",
    season: 1969,
  });
  expect(historical?.seasons).toEqual([1969]);
}, 120_000);

test("modern 3,000-player compressed season returns the identical public career response", async () => {
  const t = indexedHistory();
  await t.add(fixture(2016, 3000));
  const before = await measured(t, "Tom Brady career passing yards", true);
  const after = await measured(t, "Tom Brady career passing yards");
  expect(before.error).toBeNull();
  expect(after.error).toBeNull();
  expect(after.response).toEqual(before.response);
  expect(after.namePages).toBe(1);
  expect(after.contentReads).toBeLessThan(before.contentReads / 4);
}, 30_000);

test("suffix intersection preserves folded/compact substrings, short names, collisions and saturated suffixes", async () => {
  const t = makeTest();
  const input = fixture(2026, 0);
  const names = [
    "Tom Brady",
    "Tom Bradyson",
    "Brady Tom",
    "Thomas Brady",
    "José O’Neil",
    "Jo-se Oneil",
    "J",
    "Al",
    "Unique Name",
    ...Array.from({ length: 1001 }, (_, i) => `Common Name ${i}`),
  ];
  input.players = input.rosters = names.map((full_name, i) => ({
    gsis_id: `00-${String(i + 1).padStart(7, "0")}`,
    season: "2026",
    team: "NE",
    position: "QB",
    full_name,
  }));
  input.playerStats = [];
  await seed(t, input);
  for (const query of [
    "tombrady",
    "tom",
    "brady",
    "tom bra",
    "tom b",
    "josé",
    "joseoneil",
    "o’neil",
    "j",
    "al",
    "missing",
    "unique name",
  ]) {
    const result = await t.query(async (ctx) => {
      const ref = (await activeSeason(ctx, 2026))!;
      return {
        current: await new Snapshot(ctx, ref).names(query),
        prior: await prefixNames.call(new Snapshot(ctx, ref), query),
      };
    });
    expect(result.current, query).toEqual(result.prior);
  }
  await expect(t.query(api.football.search, { query: "common", season: 2026 })).rejects.toThrow(
    "1,000 candidates",
  );
});

test("same-name identities across seasons still require disambiguation; exact-name precedence survives", async () => {
  const t = makeTest();
  for (const season of [2015, 2016]) {
    const input = fixture(season, 0);
    input.players[0].gsis_id = season === 2015 ? "00-0000001" : id;
    input.playerStats[0].player_id = input.players[0].gsis_id;
    await seed(t, input);
  }
  const result = await t.query(api.questions.ask, {
    question: "Tom Brady career passing yards",
  });
  expect(result.kind).toBe("players");
  expect(result.matches?.map((p) => p.playerId)).toEqual([id, "00-0000001"]);
  const explicit = await t.query(api.questions.ask, {
    question: "Tom Brady passing yards in 2015",
  });
  expect(explicit.rows).toMatchObject([{ playerId: "00-0000001", value: 200 }]);
});
