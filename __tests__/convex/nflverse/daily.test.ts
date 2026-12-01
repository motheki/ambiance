import { afterEach, beforeEach, expect, test, vi, setSystemTime } from "bun:test";
import { fetchMock } from "../fetch-mock";
import { convexTest } from "convex-test";
import { convexModules } from "../modules";
import { getFunctionName, type FunctionArgs } from "convex/server";
import schema from "../../../convex/schema";
import { api, internal } from "../../../convex/_generated/api";
import * as c from "../../../convex/compact";
import {
  runDaily,
  runManual,
  dailyPolicy,
  type DailyDependencies,
} from "../../../convex/nflverse/refresh";
import * as sources from "../../../convex/nflverse/source";
import {
  derivedInput,
  runRefresh,
  type RefreshContext,
} from "../../../convex/nflverse/refresh_runner";
import { buildSeason, type SeasonInput } from "../../../convex/nflverse/model";
import { compactProjection } from "../../../convex/nflverse/compact_projection";
import {
  CHECKPOINT_WRITE_BYTES,
  CHECKPOINT_BATCH_BYTES,
  SOURCE_VERSION,
  REFRESH_WRITER_PROTOCOL,
  sameSource,
  sourceUrls,
  type SourceRevision,
} from "../../../convex/nflverse/source_revision";
const modules = convexModules();
const deployment = "synthetic-pelican-449";
const url = `https://${deployment}.convex.cloud`;
const now = Date.UTC(2026, 10, 13, 12);
const retention = c.defaultRetention(new Date(now));
const policy = { enabled: true, deployment };
// Intentionally no usage key or financial policy.
const env = {
  CONVEX_CLOUD_URL: url,
  NFLVERSE_DAILY_POLICY: JSON.stringify(policy),
};
const playerId = "00-0000001";
const gameId = "2026_01_KC_BUF";
function input(): SeasonInput {
  const player = {
    season: "2026",
    gsis_id: playerId,
    team: "KC",
    full_name: "Test Quarterback",
    position: "QB",
  };
  return {
    season: 2026,
    retrievedAt: new Date(now).toISOString(),
    teams: [
      { team_abbr: "KC", team_name: "Kansas City" },
      { team_abbr: "BUF", team_name: "Buffalo" },
    ],
    players: [player],
    rosters: [player],
    schedules: [
      {
        season: "2026",
        game_id: gameId,
        game_type: "REG",
        week: "1",
        away_team: "KC",
        home_team: "BUF",
        gameday: "2026-09-13",
        gametime: "13:00",
        away_score: "7",
        home_score: "0",
      },
    ],
    playerStats: [
      {
        season: "2026",
        season_type: "REG",
        week: "1",
        team: "KC",
        player_id: playerId,
        game_id: gameId,
        passing_yards: "200",
        completions: "10",
        attempts: "20",
        passing_tds: "1",
      },
    ],
    teamStats: [],
    plays: [1, 2].map((i) => ({
      season: "2026",
      game_id: gameId,
      play_id: String(i),
      desc: `Play ${i}`,
      qtr: "1",
      time: "12:00",
    })),
    sources: [
      {
        name: "NFLverse",
        url: sourceUrls(2026, true)[0],
        retrievedAt: new Date(now).toISOString(),
        rows: 2,
        license: "CC-BY-4.0",
      },
    ],
  };
}
function source(tag = '"v1"', r = retention): SourceRevision {
  return {
    season: r.currentSeason,
    retention: r,
    version: SOURCE_VERSION,
    projectionVersion: c.PROJECTION_VERSION,
    assets: sourceUrls(r.currentSeason, true).map((url) => ({
      url,
      resource: url,
      etag: tag,
      size: 100,
    })),
  };
}
function harness() {
  const t = convexTest(schema, modules);
  const ctx: RefreshContext = {
    runQuery: t.query as RefreshContext["runQuery"],
    runMutation: t.mutation as RefreshContext["runMutation"],
  };
  const data = { input: input(), source: source() };
  const fetcher = fetchMock().mockRejectedValue(new Error("unexpected usage/network request"));
  const load = vi.fn<DailyDependencies["load"]>(async () => structuredClone(data.input));
  const probe = vi.fn<DailyDependencies["probe"]>(async (_, r, previous) => {
    const revision = { ...data.source, retention: r };
    return { revision, unchanged: sameSource(previous, revision) };
  });
  const deps: DailyDependencies = { env, fetcher, load, probe };
  const run = () => runDaily(ctx, deps);
  const manual = (dryRun = false) => runManual(ctx, deps, { deployment, season: 2026, dryRun });
  const state = () => t.query(internal.nflverse.checkpoint.read, { season: 2026 });
  const ledger = () =>
    t.run((ctx) => ctx.db.query("footballRefreshLedger").withIndex("by_deployment").unique());
  return {
    t,
    ctx,
    deps,
    data,
    run,
    manual,
    state,
    ledger,
    load,
    probe,
    fetcher,
  };
}
async function guardedBeginArgs(
  h: ReturnType<typeof harness>,
): Promise<FunctionArgs<typeof internal.nflverse.checkpoint.begin>> {
  const p = await compactProjection(buildSeason(h.data.input), true);
  const batches = c.publicationBatches(p.objects, []);
  const availableMetrics = c.metricAvailability(p.objects, 2026);
  const writeBytes =
    c.publicationWriteBytes(batches, p.metadata, availableMetrics) +
    CHECKPOINT_WRITE_BYTES +
    batches.length * CHECKPOINT_BATCH_BYTES;
  const state = await h.state();
  return {
    deployment,
    writerProtocol: REFRESH_WRITER_PROTOCOL,
    publication: {
      season: 2026,
      base: state.active,
      root: p.root,
      fingerprint: p.fingerprint,
      metadata: p.metadata,
      availableMetrics,
      cursorSecret: "a".repeat(64),
      estimate: {
        objects: p.objects.length,
        changedObjects: p.objects.length,
        reusedObjects: 0,
        removedObjects: 0,
        jsonBytes: p.jsonBytes,
        nativeIndexBytes: p.nativeIndexBytes,
        writeBytes,
        seasonPeakBytes: writeBytes,
        globalPeakBytes: writeBytes,
      },
    },
    batches: batches.length,
    expected: { active: state.active, revision: state.revision },
    source: source(),
  };
}
beforeEach(() => {
  vi.useFakeTimers();
  setSystemTime(now);
  process.env.CONVEX_CLOUD_URL = url;
  process.env.NFLVERSE_USAGE_DEPLOY_KEY = "";
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.CONVEX_CLOUD_URL;
  delete process.env.NFLVERSE_USAGE_DEPLOY_KEY;
  vi.restoreAllMocks();
});

test("missing/disabled daily config is inert, with no credential, network or DB access", async () => {
  const h = harness(),
    ctx = { runMutation: vi.fn(), runQuery: vi.fn() };
  for (const env of [{}, { NFLVERSE_DAILY_POLICY: '{"enabled":false}' }])
    expect(await runDaily(ctx, { ...h.deps, env })).toEqual({
      outcome: "disabled",
    });
  expect(ctx.runQuery).not.toHaveBeenCalled();
  expect(ctx.runMutation).not.toHaveBeenCalled();
  expect(h.probe).not.toHaveBeenCalled();
  expect(h.fetcher).not.toHaveBeenCalled();
});
test.each([
  { NFLVERSE_DAILY_POLICY: "invalid JSON" },
  { NFLVERSE_DAILY_POLICY: JSON.stringify({ enabled: true }) },
  {
    NFLVERSE_DAILY_POLICY: JSON.stringify({ ...policy, completedSeasons: -1 }),
  },
  {
    NFLVERSE_DAILY_POLICY: JSON.stringify({ ...policy, completedSeasons: 1.5 }),
  },
  { CONVEX_CLOUD_URL: "https://synthetic-other-123.convex.cloud" },
  { CONVEX_CLOUD_URL: undefined },
])("invalid daily config fails before source or DB I/O: %j", async (change) => {
  const h = harness(),
    ctx = { runMutation: vi.fn(), runQuery: vi.fn() };
  await expect(runDaily(ctx, { ...h.deps, env: { ...env, ...change } })).rejects.toThrow(
    "INVALID_DAILY_POLICY",
  );
  expect(ctx.runQuery).not.toHaveBeenCalled();
  expect(ctx.runMutation).not.toHaveBeenCalled();
  expect(h.probe).not.toHaveBeenCalled();
});
test("all NFL history is retained by default; an explicit opt-in window has no five-season cap", () => {
  const january = dailyPolicy(env, new Date("2027-02-28T12:00:00Z"))!;
  const march = dailyPolicy(env, new Date("2027-03-01T12:00:00Z"))!;
  expect(january.retention).toEqual({
    currentSeason: 2026,
    completedSeasons: 106,
  });
  expect(march.retention).toEqual({
    currentSeason: 2027,
    completedSeasons: 107,
  });
  for (let year = 1920; year <= 2026; year++)
    expect(c.retainPlays(year, january.retention)).toBe(true);
  expect(c.retainPlays(1999, { currentSeason: 2026, completedSeasons: 27 })).toBe(true);
  expect(c.retainPlays(1998, { currentSeason: 2026, completedSeasons: 27 })).toBe(false);
  expect(
    dailyPolicy({
      ...env,
      NFLVERSE_DAILY_POLICY: JSON.stringify({
        ...policy,
        completedSeasons: 27,
      }),
    })?.retention.completedSeasons,
  ).toBe(27);
});
test("paid daily publication requires neither a usage key nor usage API calls nor a ledger", async () => {
  const h = harness();
  expect((await h.run()).outcome).toBe("published");
  expect(h.fetcher).not.toHaveBeenCalled();
  expect(await h.ledger()).toBeNull();
  const state = await h.state();
  expect<unknown>(state.checkpoint?.generation).toBe(state.active);
  expect<unknown>(state.checkpoint?.fingerprint).toBe(state.fingerprint);
  expect(state.checkpoint?.source.version).toBe(SOURCE_VERSION);
  expect(state.revision).toBe(1);
  expect(h.load).toHaveBeenCalledTimes(1);
  expect(h.load.mock.calls[0][2]).toBe(true);
  expect(h.load.mock.calls[0][3]).toEqual(state.checkpoint?.source);
});
test("registered manual action has the explicit deployment contract and persists the same checkpoint", async () => {
  const h = harness();
  vi.spyOn(sources, "probeSources").mockImplementation(h.probe);
  vi.spyOn(sources, "fetchSeason").mockImplementation(h.load);
  const result = await h.t.action(internal.nflverse.refresh.refreshSeason, {
    deployment,
    season: 2026,
  });
  expect(result.outcome).toBe("published");
  expect<unknown>((await h.state()).checkpoint?.generation).toBe(result.generation);
  expect(h.load).toHaveBeenCalledTimes(1);
  expect(h.probe).toHaveBeenCalledTimes(3); // before acquisition, before staging, before activation
});
test.each(["daily", "manual"] as const)(
  "%s unchanged fast path skips all loads, inventories, status scans and writes",
  async (mode) => {
    const h = harness();
    await h.manual();
    const before = await h.state();
    h.load.mockClear();
    h.probe.mockClear();
    const query = vi.fn(h.ctx.runQuery),
      mutation = vi.fn(h.ctx.runMutation);
    const ctx = { ...h.ctx, runQuery: query, runMutation: mutation };
    if (mode === "manual") {
      const result = await runManual(ctx, h.deps, { deployment, season: 2026 });
      expect(result).toMatchObject({
        outcome: "noop",
        generation: before.active,
        admitted: true,
        violations: [],
        estimate: { changedObjects: 0, writeBytes: 0 },
      });
    } else
      expect<unknown>(await runDaily(ctx, h.deps)).toEqual({
        outcome: "upstream_unchanged",
        season: 2026,
        generation: before.active,
      });
    expect(query.mock.calls.map(([ref]) => getFunctionName(ref))).toEqual([
      "nflverse/checkpoint:read",
      "nflverse/checkpoint:read",
    ]);
    expect(h.load).not.toHaveBeenCalled();
    expect(h.probe).toHaveBeenCalledTimes(1);
    expect(mutation).not.toHaveBeenCalled();
    expect(await h.state()).toEqual(before);
  },
);
test.each(["daily", "manual"] as const)(
  "%s bootstraps an existing current generation before a genuine unchanged result",
  async (mode) => {
    const h = harness();
    const old = await runRefresh(h.ctx, 2026, async () => input(), {
      retention,
    });
    expect((await h.state()).checkpoint).toBeNull();
    const run = mode === "daily" ? h.run : h.manual;
    const first = await run();
    expect(first.outcome).toBe(mode === "daily" ? "checkpointed" : "noop");
    expect(h.load).toHaveBeenCalledTimes(1);
    expect((await h.state()).active).toBe(old.generation);
    expect((await h.state()).revision).toBe(1);
    h.load.mockClear();
    expect((await run()).outcome).toBe(mode === "daily" ? "upstream_unchanged" : "noop");
    expect(h.load).not.toHaveBeenCalled();
    expect(await h.ledger()).toBeNull();
  },
);
test.each([350_000_001, 900_000_001, 2_000_000_000])(
  "publication and metadata bootstrap work above %s stored bytes, ignoring legacy monthly floors",
  async (storedBytes) => {
    const h = harness();
    const old = await runRefresh(h.ctx, 2026, async () => input(), {
      retention,
    });
    await h.t.run(async (ctx) => {
      const p = (await ctx.db
        .query("footballSeasons")
        .withIndex("by_season", (q) => q.eq("season", 2026))
        .unique())!;
      await ctx.db.patch(p._id, { storedBytes });
      await ctx.db.insert("footballRefreshLedger", {
        deployment,
        month: "2026-11",
        floorBytes: 10_000_000_000,
        reservedThrough: now,
        lifecycle: { outstandingGenerations: 0, legacyUntracked: true },
        bootstrapCertification: {
          writerProtocol: REFRESH_WRITER_PROTOCOL,
          startedAt: now,
        },
      });
    });
    const ledger = await h.ledger();
    expect((await h.run()).outcome).toBe("checkpointed");
    expect((await h.state()).active).toBe(old.generation);
    h.data.input.playerStats[0].passing_yards = "201";
    h.data.source = source('"v2"');
    const result = await h.run();
    expect(result).toMatchObject({
      outcome: "published",
      result: { admitted: true, violations: [] },
    });
    if (result.outcome !== "published") throw new Error("expected publication");
    expect(result.result.estimate.seasonPeakBytes).toBeGreaterThan(storedBytes);
    expect(result.result.estimate.globalPeakBytes).toBeGreaterThan(storedBytes);
    expect(await h.ledger()).toEqual(ledger);
    expect(h.fetcher).not.toHaveBeenCalled();
  },
);
test.each([350_000_001, 900_000_001, 2_000_000_000])(
  "staging accepts a %s-byte write plan without any financial ceiling",
  async (writeBytes) => {
    const h = harness(),
      args = await guardedBeginArgs(h);
    args.publication.estimate.writeBytes = writeBytes;
    const generation = await h.t.mutation(internal.nflverse.checkpoint.begin, args);
    const run = await h.t.run((ctx) => ctx.db.get(generation));
    expect(run?.estimate?.writeBytes).toBe(writeBytes);
    expect(run?.refreshLedger).toBeUndefined();
    expect(run?.watchdogJob).toBeDefined();
    await h.t.mutation(internal.nflverse.storage.fail, {
      generation,
      error: "test complete",
    });
  },
);
test("upstream rewrite with equal content is checkpoint-only, then a strict no-op", async () => {
  const h = harness();
  await h.run();
  const before = await h.state();
  h.data.source = source('"v2"');
  expect(await h.run()).toMatchObject({
    outcome: "checkpointed",
    controlWriteBytes: CHECKPOINT_WRITE_BYTES,
    result: { outcome: "noop", estimate: { writeBytes: 0, changedObjects: 0 } },
  });
  const after = await h.state();
  expect(after.active).toBe(before.active);
  expect(after.revision).toBe(before.revision + 1);
  expect(after.checkpoint?.source.assets[0].etag).toBe('"v2"');
  h.load.mockClear();
  expect((await h.run()).outcome).toBe("upstream_unchanged");
  expect(h.load).not.toHaveBeenCalled();
});
test("manual dry run pins and reverifies once without checkpoint, generation or ledger writes", async () => {
  const h = harness(),
    mutation = vi.fn(h.ctx.runMutation);
  const result = await runManual({ ...h.ctx, runMutation: mutation }, h.deps, {
    deployment,
    season: 2026,
    dryRun: true,
  });
  expect(result).toMatchObject({
    outcome: "planned",
    admitted: true,
    violations: [],
    generation: null,
  });
  expect(h.load).toHaveBeenCalledTimes(1);
  expect(h.load.mock.calls[0][3]).toEqual(source());
  expect(h.probe).toHaveBeenCalledTimes(2);
  expect(mutation).not.toHaveBeenCalled();
  expect((await h.state()).active).toBeNull();
});
test("corrections and deleted plays preserve unrelated content objects", async () => {
  const h = harness();
  await h.run();
  const rows = () =>
    h.t.run((ctx) =>
      ctx.db
        .query("footballContent")
        .withIndex("by_season_and_hash", (q) => q.eq("season", 2026))
        .take(1000),
    );
  const player = (await rows()).find((r) => r.key === `details/${c.detailShard(playerId)}`)!;
  expect(player).toBeDefined();
  h.data.input.plays![0].desc = "Corrected play";
  h.data.input.plays!.pop();
  h.data.source = source('"v2"');
  const result = await h.run();
  if (result.outcome !== "published") throw new Error("Expected publication");
  expect(result.result.estimate.changedObjects).toBeGreaterThan(0);
  expect(result.result.estimate.reusedObjects).toBeGreaterThan(0);
  expect(result.result.estimate.removedObjects).toBeGreaterThan(0);
  expect((await rows()).find((r) => r.hash === player.hash)?._id).toBe(player._id);
  expect(
    (await h.t.query(api.football.gameProfile, { id: gameId }))?.plays.map((p) => p.text),
  ).toEqual(["Corrected play"]);
});
test.each(["source", "projection", "retention", "generation"])(
  "checkpoint is bound to %s",
  async (change) => {
    const h = harness();
    await h.run();
    await h.t.run(async (ctx) => {
      const p = (await ctx.db
        .query("footballSeasons")
        .withIndex("by_season", (q) => q.eq("season", 2026))
        .unique())!;
      const cp = structuredClone(p.checkpoint!);
      if (change === "source") cp.source.version--;
      if (change === "projection") cp.source.projectionVersion--;
      if (change === "retention") cp.source.retention.completedSeasons--;
      if (change === "generation") cp.fingerprint = "0".repeat(64);
      await ctx.db.patch(p._id, { checkpoint: cp });
    });
    h.load.mockClear();
    expect((await h.run()).outcome).toBe("checkpointed");
    expect(h.load).toHaveBeenCalledTimes(1);
  },
);
test.each(["daily", "manual"] as const)(
  "%s source replacement after acquisition aborts before staging",
  async (mode) => {
    const h = harness(),
      mutation = vi.fn(h.ctx.runMutation);
    h.load.mockImplementationOnce(async () => {
      h.data.source = source('"v2"');
      return input();
    });
    const ctx = { ...h.ctx, runMutation: mutation };
    await expect(
      mode === "daily"
        ? runDaily(ctx, h.deps)
        : runManual(ctx, h.deps, { deployment, season: 2026 }),
    ).rejects.toThrow("SOURCE_REVISION_CHANGED");
    expect(mutation).not.toHaveBeenCalled();
    expect(await h.ledger()).toBeNull();
  },
);
test("source replacement during upload prevents activation and preserves the previous checkpoint", async () => {
  const h = harness();
  await h.run();
  const before = await h.state();
  h.data.source = source('"v2"');
  h.data.input.playerStats[0].passing_yards = "201";
  const ctx: RefreshContext = {
    ...h.ctx,
    runMutation: async (ref, args) => {
      const result = await h.ctx.runMutation(ref, args);
      if (getFunctionName(ref) === "nflverse/storage:put") h.data.source = source('"v3"');
      return result;
    },
  };
  await expect(runManual(ctx, h.deps, { deployment, season: 2026 })).rejects.toThrow(
    "SOURCE_REVISION_CHANGED",
  );
  expect((await h.state()).active).toBe(before.active);
  expect((await h.state()).checkpoint).toEqual(before.checkpoint);
  expect((await h.state()).pending).toBeNull();
});
test.each(["publication", "metadata"])(
  "late %s cannot overwrite a newer checkpoint revision",
  async (kind) => {
    const h = harness();
    await h.run();
    h.data.source = source('"v2"');
    if (kind === "publication") h.data.input.playerStats[0].passing_yards = "201";
    h.load.mockImplementationOnce(async () => {
      await h.t.run(async (ctx) => {
        const p = (await ctx.db
          .query("footballSeasons")
          .withIndex("by_season", (q) => q.eq("season", 2026))
          .unique())!;
        await ctx.db.patch(p._id, {
          checkpointRevision: p.checkpointRevision! + 1,
        });
      });
      return structuredClone(h.data.input);
    });
    await expect(h.run()).rejects.toThrow("STALE_CHECKPOINT");
    expect((await h.state()).checkpoint?.source.assets[0].etag).toBe('"v1"');
  },
);
test("a generation change during acquisition cannot be adopted as a new base", async () => {
  const h = harness();
  await h.run();
  h.data.source = source('"v2"');
  h.load.mockImplementationOnce(async () => {
    const newer = input();
    newer.playerStats[0].passing_yards = "999";
    await runDaily(h.ctx, { ...h.deps, load: async () => newer });
    return input();
  });
  await expect(h.run()).rejects.toThrow("STALE_BASE");
});
test("unchanged probe races are fenced without any write", async () => {
  const h = harness();
  await h.run();
  h.probe.mockImplementationOnce(async (_, __, previous) => {
    await h.t.run(async (ctx) => {
      const p = (await ctx.db
        .query("footballSeasons")
        .withIndex("by_season", (q) => q.eq("season", 2026))
        .unique())!;
      await ctx.db.patch(p._id, {
        checkpointRevision: p.checkpointRevision! + 1,
      });
    });
    return { revision: previous!, unchanged: true };
  });
  const mutation = vi.fn(h.ctx.runMutation);
  await expect(runDaily({ ...h.ctx, runMutation: mutation }, h.deps)).rejects.toThrow(
    "STALE_CHECKPOINT",
  );
  expect(mutation).not.toHaveBeenCalled();
});
test("metadata-only bootstrap also reverifies sources before checkpoint commit", async () => {
  const h = harness();
  await h.run();
  const before = await h.state();
  h.data.source = source('"v2"');
  h.load.mockImplementationOnce(async () => {
    h.data.source = source('"v3"');
    return input();
  });
  await expect(h.run()).rejects.toThrow("SOURCE_REVISION_CHANGED");
  expect(await h.state()).toEqual(before);
});
test("failed publication leaves the old checkpoint and releases the pending writer for bounded GC", async () => {
  const h = harness();
  await h.run();
  const before = await h.state();
  h.data.input.playerStats[0].passing_yards = "201";
  h.data.source = source('"v2"');
  const ctx: RefreshContext = {
    ...h.ctx,
    runMutation: async (ref, args) => {
      if (getFunctionName(ref).endsWith(":put")) throw new Error("injected failure");
      return h.ctx.runMutation(ref, args);
    },
  };
  await expect(runDaily(ctx, h.deps)).rejects.toThrow("injected failure");
  expect((await h.state()).checkpoint).toEqual(before.checkpoint);
  expect((await h.state()).pending).toBeNull();
  const failed = (await h.t.query(internal.nflverse.storage.status, { season: 2026 })).latest!;
  expect(failed.state).toBe("failed");
  expect(failed.watchdogJob).toBeUndefined();
  expect(failed.cleanupJob).toBeDefined();
  expect(
    await h.t.mutation(internal.nflverse.storage.cleanup, {
      generation: failed._id,
    }),
  ).toBe(true);
});
test("lease watchdog fails abandoned staging and cleanup drains without a financial ledger", async () => {
  const h = harness(),
    args = await guardedBeginArgs(h);
  const generation = await h.t.mutation(internal.nflverse.checkpoint.begin, args);
  vi.advanceTimersByTime(16 * 60_000);
  await h.t.finishAllScheduledFunctions(() => vi.runAllTimers());
  const run = await h.t.run((ctx) => ctx.db.get(generation));
  expect(run?.state).toBe("failed");
  expect(run?.gcDone).toBe(true);
  expect(run?.watchdogJob).toBeUndefined();
  expect(run?.cleanupJob).toBeUndefined();
  expect((await h.state()).pending).toBeNull();
  expect(await h.ledger()).toBeNull();
});

test("a final score carries the derived views over; a statistic rebuilds them", async () => {
  const h = harness();
  const builds = async () =>
    (await h.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).filter(
      (job) => job.name === "nflverse/derived:buildSeason",
    ).length;
  const derived = () =>
    h.t.run(async (ctx) => [
      ...(await ctx.db.query("footballLeaders").collect()),
      ...(await ctx.db.query("footballPeers").collect()),
    ]);
  await h.run();
  expect(await builds()).toBe(1);
  await h.t.finishAllScheduledFunctions(vi.runAllTimers);
  const first = (await h.state()).active;
  const built = await derived();
  expect(built.length).toBeGreaterThan(0);
  expect(built.every((doc) => doc.generation === first)).toBe(true);

  // Only the game changed: nothing the leaders or peers are computed from.
  h.data.input.schedules[0].home_score = "3";
  h.data.source = source('"v2"');
  expect((await h.run()).outcome).toBe("published");
  const second = (await h.state()).active;
  expect(second).not.toBe(first);
  expect(await builds()).toBe(1);
  const carried = await derived();
  expect(carried.map((doc) => doc._id)).toEqual(built.map((doc) => doc._id));
  expect(carried.every((doc) => doc.generation === second)).toBe(true);
  expect((await h.t.query(api.football.gameProfile, { id: gameId }))?.game.homeScore).toBe(3);
  await h.t.finishAllScheduledFunctions(vi.runAllTimers);

  // A statistic changed: the views are rebuilt for the new snapshot.
  h.data.input.playerStats[0].passing_yards = "250";
  h.data.source = source('"v3"');
  expect((await h.run()).outcome).toBe("published");
  expect(await builds()).toBe(2);
  await h.t.finishAllScheduledFunctions(vi.runAllTimers);
  const third = (await h.state()).active;
  expect((await derived()).every((doc) => doc.generation === third)).toBe(true);
});

test("views that were not current for the replaced snapshot are rebuilt, not carried", async () => {
  const h = harness();
  await h.run();
  // The first build never ran, so there is nothing current to carry.
  h.data.input.schedules[0].home_score = "3";
  h.data.source = source('"v2"');
  expect((await h.run()).outcome).toBe("published");
  const jobs = await h.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
  expect(jobs.filter((job) => job.name === "nflverse/derived:buildSeason")).toHaveLength(2);
});

test("only content a final score rewrites is left out of the derived inputs", () => {
  for (const key of ["@root", "@index/7", "g/2026_01_KC_BUF", "t/12", "plays/2026_01_KC_BUF/0"])
    expect(derivedInput(key)).toBe(false);
  expect(derivedInput("directory/games")).toBe(false);
  expect(derivedInput("directory/games/0")).toBe(false);
  for (const key of [
    "directory/players/99",
    "directory/players/99/0",
    "totals/99/0",
    "details/3",
    "roster/12/0",
    "box/2026_01_KC_BUF/0",
    "directory/gamesX",
    "some/new/family",
  ])
    expect(derivedInput(key)).toBe(true);
});

test("publication keeps the season catalog, which answers the season list in one read", async () => {
  const h = harness();
  const catalog = () => h.t.run((ctx) => ctx.db.query("footballCatalog").collect());
  expect(await h.t.query(api.football.seasons, {})).toEqual([]);
  await h.run();
  const first = (await h.state()).active!;
  expect((await catalog()).map((doc) => doc.seasons)).toEqual([[{ season: 2026, active: first }]]);
  expect(await h.t.query(api.football.seasons, {})).toEqual([2026]);

  // A republication replaces the season's entry; it never adds a second one.
  h.data.input.schedules[0].home_score = "3";
  h.data.source = source('"v2"');
  await h.run();
  const second = (await h.state()).active!;
  expect((await catalog()).map((doc) => doc.seasons)).toEqual([[{ season: 2026, active: second }]]);
  expect((await h.t.query(api.football.gameProfile, { id: gameId }))?.game.homeScore).toBe(3);
});

test("a deployment published before the catalog is answered from its control documents", async () => {
  const h = harness();
  await h.run();
  const active = (await h.state()).active!;
  await h.t.run(async (ctx) => {
    for (const doc of await ctx.db.query("footballCatalog").collect())
      await ctx.db.delete("footballCatalog", doc._id);
  });
  expect(await h.t.query(api.football.seasons, {})).toEqual([2026]);
  expect((await h.t.query(api.football.gameProfile, { id: gameId }))?.game.id).toBe(gameId);
  // Building it is idempotent and lists exactly the published seasons.
  expect(await h.t.mutation(internal.nflverse.storage.rebuildCatalog, {})).toBe(1);
  expect(await h.t.mutation(internal.nflverse.storage.rebuildCatalog, {})).toBe(1);
  const docs = await h.t.run((ctx) => ctx.db.query("footballCatalog").collect());
  expect(docs.map((doc) => doc.seasons)).toEqual([[{ season: 2026, active }]]);
});
