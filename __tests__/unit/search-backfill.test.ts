import { expect, test, vi } from "vite-plus/test";
import { getFunctionName } from "convex/server";
import {
  HELP,
  createSearchSession,
  main,
  parseSearchArgs,
  type SearchOperatorSession,
  type SyncResult,
} from "../../scripts/convex/search-backfill";

const deployment = "synthetic-pelican-449";
const url = `https://${deployment}.convex.cloud`;
const result = (
  league: "nfl" | "college",
  season: number,
  outcome: SyncResult["outcome"],
): SyncResult => ({
  league,
  season,
  outcome,
  generation: "generation-id",
  entities: 2100,
  players: 2068,
  teams: 32,
  transactions: 8,
  counts: { inserted: 2100, updated: 0, unchanged: 0, retired: 0, deleted: 0 },
  ms: 4200,
});
function harness(type = "dev", sync?: SearchOperatorSession["sync"]) {
  const session: SearchOperatorSession = {
    deployment,
    url,
    type,
    seasons: vi.fn(async (league) => (league === "nfl" ? [2026, 2025] : [2025])),
    sync: vi.fn(
      sync ??
        (async ({ league, season, dryRun }) =>
          result(league, season, dryRun ? "planned" : "synced")),
    ),
    status: vi.fn(async () => ({
      generation: "g",
      shards: 64,
      members: 2100,
      secret: "x",
    })),
    build: vi.fn(async ({ season, dryRun }) => ({
      season,
      outcome: dryRun ? ("planned" as const) : ("built" as const),
      generation: "generation-id",
      leaders: 40,
      peers: 9,
      ms: 900,
    })),
    profiles: vi.fn(async ({ season, dryRun }) => ({
      season,
      outcome: dryRun
        ? ("planned" as const)
        : season === 2025
          ? ("current" as const)
          : ("built" as const),
      generation: "generation-id",
      rows: 4200,
      written: season === 2025 ? 0 : 4200,
      removed: 0,
      ms: 5000,
    })),
  };
  const emitted: unknown[] = [];
  const connect = vi.fn(async () => session);
  let clock = 0;
  return {
    session,
    emitted,
    connect,
    deps: {
      now: () => (clock += 10),
      emit: (v: unknown) => void emitted.push(v),
      connect,
    },
  };
}
const base = ["--deployment", deployment];
const write = [...base, "--write", "--confirm-deployment", deployment];

test("help prints usage without authenticating", async () => {
  const { deps, connect, emitted } = harness();
  await main(["--help"], deps);
  expect(emitted).toEqual([HELP]);
  expect(connect).not.toHaveBeenCalled();
});

test("arguments need an explicit deployment; writes need a matching confirmation", () => {
  expect(parseSearchArgs(base)).toMatchObject({
    leagues: ["nfl", "college"],
    mode: "dry-run",
  });
  expect(parseSearchArgs([...base, "--league", "college", "--from", "2004"])).toMatchObject({
    leagues: ["college"],
    from: 2004,
  });
  for (const args of [
    [],
    ["--deployment", "production"],
    [...base, "--league", "nba"],
    [...base, "--from", "2025", "--to", "2024"],
    [...base, "--from", "20x5"],
    [...base, "--write"],
    [...base, "--write", "--confirm-deployment", "synthetic-other-1"],
    [...base, "--write", "--status"],
    [...base, "--unknown"],
    [...base, "--view", "nope"],
    [...base, "--view", "stats", "--league", "college"],
    [...base, "--view", "stats", "--status"],
    [...base, "--view", "profiles", "--league", "all"],
    [...base, "--view", "profiles", "--status"],
  ])
    expect(() => parseSearchArgs(args)).toThrow();
});

test("the default dry run plans every published season of both leagues", async () => {
  const { deps, session, emitted } = harness();
  const summary = await main(base, deps);
  expect((session.sync as ReturnType<typeof vi.fn>).mock.calls).toEqual([
    [{ league: "nfl", season: 2026, dryRun: true }],
    [{ league: "nfl", season: 2025, dryRun: true }],
    [{ league: "college", season: 2025, dryRun: true }],
  ]);
  expect(emitted[0]).toEqual({
    target: `dev:${deployment}`,
    view: "search",
    mode: "dry-run",
    leagues: ["nfl", "college"],
    seasons: 3,
  });
  expect(summary).toMatchObject({ attempted: 3, succeeded: 3, complete: true });
});

test("production writes need the second confirmation; ranges narrow seasons", async () => {
  const prod = harness("prod");
  await expect(main(write, prod.deps)).rejects.toThrow(
    "PRODUCTION_WRITE_REQUIRES_MATCHING_CONFIRMATION",
  );
  expect(prod.session.sync).not.toHaveBeenCalled();
  const confirmed = harness("prod");
  await main(
    [...write, "--confirm-production-write", deployment, "--league", "nfl", "--to", "2025"],
    confirmed.deps,
  );
  expect((confirmed.session.sync as ReturnType<typeof vi.fn>).mock.calls).toEqual([
    [{ league: "nfl", season: 2025, dryRun: false }],
  ]);
});

test("status echoes only public fields", async () => {
  const { deps, emitted } = harness();
  await main([...base, "--status", "--league", "college"], deps);
  expect(emitted[1]).toEqual({
    league: "college",
    season: 2025,
    status: { generation: "g", shards: 64, members: 2100 },
  });
});

test("failures and stale or malformed results never pass as success", async () => {
  const failing: SearchOperatorSession["sync"] = async ({ league, season }) => {
    if (season === 2026) throw new Error("secret backend detail");
    return result(league, season, "synced");
  };
  const stop = harness("dev", failing);
  await expect(main(write, stop.deps)).rejects.toThrow("SEASONS_FAILED: nfl:2026");
  expect(stop.session.sync).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(stop.emitted)).not.toContain("secret");
  const proceed = harness("dev", failing);
  await expect(main([...write, "--continue-on-error"], proceed.deps)).rejects.toThrow(
    "SEASONS_FAILED: nfl:2026",
  );
  expect(proceed.session.sync).toHaveBeenCalledTimes(3);
  for (const broken of [
    result("nfl", 2026, "stale"),
    result("nfl", 2026, "planned"),
    { ...result("nfl", 2026, "synced"), season: 2020 },
    { ...result("nfl", 2026, "synced"), entities: -1 },
  ]) {
    const { deps, emitted } = harness("dev", async () => broken as SyncResult);
    await expect(main(write, deps)).rejects.toThrow("SEASONS_FAILED");
    expect(emitted).toContainEqual(expect.objectContaining({ outcome: "failed" }));
  }
});

test("the session calls the internal search functions", async () => {
  const calls: string[] = [];
  const client = {
    query: async (fn: never) => void calls.push(getFunctionName(fn)),
    action: async (fn: never) => void calls.push(getFunctionName(fn)),
  };
  const session = createSearchSession({
    client,
    deployment,
    url,
    type: "dev",
  } as unknown as Parameters<typeof createSearchSession>[0]);
  await session.seasons("nfl");
  await session.sync({ league: "nfl", season: 2025, dryRun: true });
  await session.status({ league: "nfl", season: 2025 });
  await session.build({ season: 2025, dryRun: true });
  await session.profiles({ season: 2025, dryRun: true });
  expect(calls).toEqual([
    "search/sync:seasons",
    "search/sync:syncSeason",
    "search/sync:status",
    "nflverse/derived:buildSeason",
    "nflverse/profiles:buildSeason",
  ]);
});

test("the stats view builds NFL leaderboards per published season", async () => {
  const { deps, session, emitted } = harness();
  await main([...write, "--view", "stats"], deps);
  expect((session.build as ReturnType<typeof vi.fn>).mock.calls).toEqual([
    [{ season: 2026, dryRun: false }],
    [{ season: 2025, dryRun: false }],
  ]);
  expect(session.sync).not.toHaveBeenCalled();
  expect(emitted[1]).toEqual({
    league: "nfl",
    season: 2026,
    result: {
      season: 2026,
      outcome: "built",
      generation: "generation-id",
      leaders: 40,
      peers: 9,
      ms: 900,
    },
  });
});

test("the profiles view builds NFL profile rows per published season", async () => {
  const { deps, session, emitted } = harness();
  const summary = await main([...write, "--view", "profiles"], deps);
  expect((session.profiles as ReturnType<typeof vi.fn>).mock.calls).toEqual([
    [{ season: 2026, dryRun: false }],
    [{ season: 2025, dryRun: false }],
  ]);
  expect(session.sync).not.toHaveBeenCalled();
  expect(session.build).not.toHaveBeenCalled();
  expect(emitted[1]).toEqual({
    league: "nfl",
    season: 2026,
    result: {
      season: 2026,
      outcome: "built",
      generation: "generation-id",
      rows: 4200,
      written: 4200,
      removed: 0,
      ms: 5000,
    },
  });
  // A season already built for its snapshot is a success, not a failure.
  expect(emitted[2]).toMatchObject({ season: 2025, result: { outcome: "current", written: 0 } });
  expect(summary).toMatchObject({ complete: true, succeeded: 2 });
});

test("a profile build that lost its snapshot fails the season", async () => {
  const { deps, session, emitted } = harness();
  (session.profiles as ReturnType<typeof vi.fn>).mockImplementation(async ({ season }) => ({
    season,
    outcome: "stale",
    generation: "generation-id",
    rows: 0,
    written: 0,
    removed: 0,
    ms: 1,
  }));
  await expect(main([...write, "--view", "profiles"], deps)).rejects.toThrow("SEASONS_FAILED");
  expect(emitted).toContainEqual(
    expect.objectContaining({ outcome: "failed", error: "SEASON_REPUBLISHED_DURING_SYNC" }),
  );
});
