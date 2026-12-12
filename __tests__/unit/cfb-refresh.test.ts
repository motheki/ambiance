import { expect, test, vi } from "vite-plus/test";
import { getFunctionName } from "convex/server";
import {
  HELP,
  createCfbSession,
  main,
  parseCfbArgs,
  type CfbOperatorSession,
} from "../../scripts/convex/cfb-refresh";
import type { RefreshResult } from "../../convex/cfb/publish";

const deployment = "synthetic-pelican-449";
const url = `https://${deployment}.convex.cloud`;
const now = Date.UTC(2026, 10, 24);
const result = (season: number, outcome: RefreshResult["outcome"]): RefreshResult => ({
  season,
  outcome,
  generation: outcome === "planned" ? null : "generation-id",
  fingerprint: "a".repeat(64),
  teams: 265,
  players: 15611,
  games: 1530,
  boxes: 905,
  documents: 18313,
  bytes: 11_438_885,
  poll: "AP Top 25 · Final Rankings",
  fbsGames: 934,
  fbsBoxScoreGames: 934,
});
function harness(type = "dev", refresh?: CfbOperatorSession["refresh"]) {
  const session: CfbOperatorSession = {
    deployment,
    url,
    type,
    refresh: vi.fn(
      refresh ?? (async ({ season, dryRun }) => result(season, dryRun ? "planned" : "published")),
    ),
    status: vi.fn(async () => ({
      season: 2025,
      checkedAt: now,
      active: {
        generation: "g",
        state: "active",
        fingerprint: "f",
        teams: 265,
        secret: { nested: true },
      },
      writing: [],
    })),
  };
  const emitted: unknown[] = [];
  const connect = vi.fn(async () => session);
  const deps = {
    now: () => now,
    emit: (value: unknown) => void emitted.push(value),
    connect,
  };
  return { session, emitted, connect, deps };
}
const base = ["--deployment", deployment, "--from", "2024", "--to", "2025"];

test("help prints usage without authenticating", async () => {
  const { deps, connect, emitted } = harness();
  await main(["--help"], deps);
  expect(emitted).toEqual([HELP]);
  expect(connect).not.toHaveBeenCalled();
});

test("arguments require an explicit deployment and a supported season range", () => {
  const date = new Date(now);
  expect(parseCfbArgs(base, date)).toMatchObject({
    from: 2024,
    to: 2025,
    mode: "dry-run",
  });
  expect(parseCfbArgs(["--deployment", deployment, "--from", "2004"], date)).toMatchObject({
    from: 2004,
    to: 2004,
  });
  for (const args of [
    ["--from", "2025"],
    ["--deployment", "production", "--from", "2025"],
    ["--deployment", deployment],
    ["--deployment", deployment, "--from", "2003"],
    ["--deployment", deployment, "--from", "2027"],
    ["--deployment", deployment, "--from", "2025", "--to", "2024"],
    ["--deployment", deployment, "--from", "20x5"],
    [...base, "--write"],
    [...base, "--write", "--confirm-deployment", "synthetic-other-1"],
    [...base, "--write", "--status"],
    [...base, "--unknown"],
    [...base, "positional"],
  ])
    expect(() => parseCfbArgs(args, date)).toThrow();
});

test("the default mode is a dry run that plans every season in order", async () => {
  const { deps, session, emitted } = harness();
  const summary = await main(base, deps);
  expect((session.refresh as ReturnType<typeof vi.fn>).mock.calls).toEqual([
    [{ season: 2024, dryRun: true }],
    [{ season: 2025, dryRun: true }],
  ]);
  expect(emitted[0]).toEqual({
    target: `dev:${deployment}`,
    mode: "dry-run",
    seasons: [2024, 2025],
  });
  expect(emitted[1]).toEqual({
    season: 2024,
    result: {
      season: 2024,
      outcome: "planned",
      generation: null,
      fingerprint: "a".repeat(64),
      poll: "AP Top 25 · Final Rankings",
      teams: 265,
      players: 15611,
      games: 1530,
      boxes: 905,
      documents: 18313,
      bytes: 11_438_885,
      fbsGames: 934,
      fbsBoxScoreGames: 934,
    },
  });
  expect(summary).toMatchObject({
    attempted: 2,
    succeeded: 2,
    failed: [],
    complete: true,
  });
});

test("writes need a matching confirmation, and production a second one", async () => {
  const write = [...base, "--write", "--confirm-deployment", deployment];
  const dev = harness("dev");
  await main(write, dev.deps);
  expect((dev.session.refresh as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual([
    { season: 2024, dryRun: false },
  ]);
  const prod = harness("prod");
  await expect(main(write, prod.deps)).rejects.toThrow(
    "PRODUCTION_WRITE_REQUIRES_MATCHING_CONFIRMATION",
  );
  expect(prod.session.refresh).not.toHaveBeenCalled();
  await expect(
    main([...write, "--confirm-production-write", "synthetic-other-1"], prod.deps),
  ).rejects.toThrow("PRODUCTION_WRITE_REQUIRES_MATCHING_CONFIRMATION");
  const confirmed = harness("prod");
  await main([...write, "--confirm-production-write", deployment], confirmed.deps);
  expect(confirmed.session.refresh).toHaveBeenCalledTimes(2);
  // A dry run against production needs no write confirmation.
  const planned = harness("prod");
  await main(base, planned.deps);
  expect(planned.session.refresh).toHaveBeenCalledTimes(2);
});

test("a connection for a different deployment is refused before any call", async () => {
  const { deps, session } = harness();
  session.url = "https://synthetic-other-1.convex.cloud";
  await expect(main(base, deps)).rejects.toThrow("TARGET_MISMATCH");
  expect(session.refresh).not.toHaveBeenCalled();
});

test("failures stop the run unless asked to continue, and never leak backend errors", async () => {
  const failing: CfbOperatorSession["refresh"] = async ({ season }) => {
    if (season === 2024) throw new Error("secret backend detail");
    return result(season, "published");
  };
  const write = [...base, "--write", "--confirm-deployment", deployment];
  const stop = harness("dev", failing);
  await expect(main(write, stop.deps)).rejects.toThrow("SEASONS_FAILED: 2024");
  expect(stop.session.refresh).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(stop.emitted)).not.toContain("secret");
  expect(stop.emitted.at(-1)).toEqual({
    summary: expect.objectContaining({
      attempted: 1,
      failed: [2024],
      unattempted: 1,
      complete: false,
    }),
  });
  const proceed = harness("dev", failing);
  await expect(main([...write, "--continue-on-error"], proceed.deps)).rejects.toThrow(
    "SEASONS_FAILED: 2024",
  );
  expect(proceed.session.refresh).toHaveBeenCalledTimes(2);
  expect(proceed.emitted).toContainEqual({
    season: 2024,
    outcome: "failed",
    error: "REFRESH_FAILED",
  });
});

test("a malformed refresh result is rejected rather than reported as success", async () => {
  for (const broken of [
    { ...result(2024, "published"), season: 2023 },
    { ...result(2024, "planned") }, // a write must not come back as a plan
    { ...result(2024, "published"), generation: null },
    { ...result(2024, "published"), fingerprint: "not-a-hash" },
    { ...result(2024, "published"), players: -1 },
  ]) {
    const { deps, emitted } = harness("dev", async () => broken as RefreshResult);
    await expect(
      main([...base, "--write", "--confirm-deployment", deployment], deps),
    ).rejects.toThrow("SEASONS_FAILED: 2024");
    expect(emitted).toContainEqual({
      season: 2024,
      outcome: "failed",
      error: "INVALID_REFRESH_RESULT",
    });
  }
});

test("status reads each season and echoes scalar fields only", async () => {
  const { deps, session, emitted } = harness();
  await main([...base, "--status"], deps);
  expect(session.refresh).not.toHaveBeenCalled();
  expect((session.status as ReturnType<typeof vi.fn>).mock.calls).toEqual([[2024], [2025]]);
  expect(emitted[1]).toEqual({
    season: 2024,
    status: {
      checkedAt: now,
      active: {
        generation: "g",
        state: "active",
        fingerprint: "f",
        teams: 265,
      },
      writing: 0,
    },
  });
});

test("the session adapter routes to the CFB refresh action and status query only", async () => {
  type Connection = Parameters<typeof createCfbSession>[0];
  const query = vi.fn<Connection["client"]["query"]>();
  const action = vi.fn<Connection["client"]["action"]>();
  const session = createCfbSession({
    deployment,
    url,
    type: "dev",
    client: { query, action, setAdminAuth: vi.fn(() => {}) },
    readUsage: vi.fn(async () => {
      throw new Error("not available");
    }),
  });
  await session.refresh({ season: 2025, dryRun: true });
  expect(getFunctionName(action.mock.calls[0][0])).toBe("cfb/ingest:refreshSeason");
  expect(action.mock.calls[0][1]).toEqual({ season: 2025, dryRun: true });
  await session.status(2025);
  expect(getFunctionName(query.mock.calls[0][0])).toBe("cfb/store:status");
  expect(query.mock.calls[0][1]).toEqual({ season: 2025 });
  expect(session).not.toHaveProperty("client");
});
