import { afterEach, beforeEach, expect, mock, test } from "bun:test";

// Process-isolated: exercise real server validation + routes, stub only I/O/cache boundaries.
const store = {
  getDataset: mock<(season?: number) => Promise<unknown>>(async () => null),
  getAvailableSeasons: mock(async () => [2025]),
  searchPlayers: mock<(input: unknown) => Promise<unknown>>(async () => ({
    players: [],
    total: 0,
    hasMore: false,
  })),
  getPlayerProfile: mock<(id: string, season?: number) => Promise<unknown>>(
    async () => null,
  ),
  getTeamProfile: mock<(id: string, season?: number) => Promise<unknown>>(
    async () => null,
  ),
  getGameProfile: mock<(id: string) => Promise<unknown>>(async () => null),
};
const importer = mock<(options: unknown) => Promise<unknown[]>>(async () => []);
const historical = mock(async () => 1922);
const invalidate = mock(() => {});
mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({
  cacheLife: mock(() => {}),
  cacheTag: mock(() => {}),
  revalidateTag: invalidate,
}));
mock.module("../../src/lib/nfl-store", () => ({ createNflStore: () => store }));
mock.module("../../src/lib/football/ingest", () => ({
  createFootballImporter: () => importer,
}));
mock.module("../../src/lib/football/cron", () => ({
  nextHistoricalSeason: historical,
}));
const { GET: dataset } = await import("../../src/app/api/nfl/route");
const { GET: search } = await import("../../src/app/api/nfl/players/route");
const { GET: player } =
  await import("../../src/app/api/nfl/players/[id]/route");
const { GET: team } = await import("../../src/app/api/nfl/teams/[id]/route");
const { GET: game } = await import("../../src/app/api/nfl/games/[id]/route");
const { GET: cron, maxDuration } =
  await import("../../src/app/api/cron/nfl/route");
const { POST: revalidate } =
  await import("../../src/app/api/nfl/revalidate/route");
const { NflError } = await import("../../src/lib/nflread");
const request = (path: string, authorization?: string) =>
  new Request(`http://localhost${path}`, {
    headers: authorization === undefined ? {} : { authorization },
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
beforeEach(() => {
  for (const fn of Object.values(store)) fn.mockClear();
  importer.mockClear();
  historical.mockClear();
  invalidate.mockClear();
  delete process.env.CRON_SECRET;
  process.env.FOOTBALL_IMPORT_ENABLED = "false";
  delete process.env.FOOTBALL_CONFIRM_DATABASE;
});
afterEach(() => {
  delete process.env.CRON_SECRET;
  process.env.FOOTBALL_IMPORT_ENABLED = "false";
  delete process.env.FOOTBALL_CONFIRM_DATABASE;
});
async function safeFailure(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.text()).not.toMatch(
    /synthetic-secret|SELECT|private-driver/,
  );
}

test("dataset validates bounds and duplicate/unknown arguments before touching storage", async () => {
  for (const query of [
    "season=2025&season=2026",
    "season=1921",
    "season=9999",
    "season=2025.0",
    "season=",
    "secret=x",
    "season=2025%20",
  ]) {
    await safeFailure(await dataset(request(`/api/nfl?${query}`)), 400);
  }
  expect(store.getDataset).not.toHaveBeenCalled();
});
test("public dataset caches only successful non-empty reads and redacts raw failures", async () => {
  const payload = {
    schemaVersion: 1,
    season: 2025,
    players: [{ id: "3139477" }],
    sources: [{ name: "ESPN" }],
  };
  store.getDataset.mockResolvedValueOnce(payload);
  const success = await dataset(request("/api/nfl?season=2025"));
  expect(await success.json()).toEqual(payload);
  expect(success.headers.get("cache-control")).toContain("s-maxage=300");
  expect(success.headers.get("x-content-type-options")).toBe("nosniff");
  expect(store.getDataset).toHaveBeenCalledWith(2025);
  const empty = await dataset(request("/api/nfl"));
  expect(await empty.json()).toBeNull();
  expect(empty.headers.get("cache-control")).toBe("no-store");
  store.getDataset.mockRejectedValueOnce(
    new Error("synthetic-secret SELECT private-driver"),
  );
  await safeFailure(await dataset(request("/api/nfl")), 503);
});
test("search rejects malformed and unbounded inputs before storage", async () => {
  for (const query of [
    "query=x&query=y",
    "unexpected=x",
    "offset=-1",
    "offset=1.5",
    "limit=0",
    "limit=101",
    "season=9999",
    "query=" + "x".repeat(201),
  ]) {
    await safeFailure(await search(request(`/api/nfl/players?${query}`)), 400);
  }
  expect(store.searchPlayers).not.toHaveBeenCalled();
});
test("search passes literal quotes/wildcards through validated public pagination", async () => {
  const query = "' OR 1=1 -- %_";
  const response = await search(
    request(
      `/api/nfl/players?${new URLSearchParams({ query, season: "2025", limit: "25", offset: "25" })}`,
    ),
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    players: [],
    total: 0,
    hasMore: false,
  });
  expect(store.searchPlayers).toHaveBeenCalledWith(
    expect.objectContaining({
      query: query.toLowerCase(),
      season: 2025,
      limit: 25,
      offset: 25,
    }),
  );
  expect(response.headers.get("cache-control")).toContain("s-maxage=60");
});
for (const [name, handler, read] of [
  ["players", player, store.getPlayerProfile],
  ["teams", team, store.getTeamProfile],
  ["games", game, store.getGameProfile],
] as const) {
  test(`${name} profiles validate ESPN identities, distinguish missing data and redact failures`, async () => {
    await safeFailure(
      await handler(request(`/api/nfl/${name}/invalid`), params("invalid")),
      400,
    );
    expect(read).not.toHaveBeenCalled();
    const missing = await handler(
      request(`/api/nfl/${name}/123`),
      params("123"),
    );
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");
    expect(await missing.json()).toBeNull();
    read.mockResolvedValueOnce({ id: "123", sources: [{ name: "ESPN" }] });
    const success = await handler(
      request(`/api/nfl/${name}/123`),
      params("123"),
    );
    expect(success.status).toBe(200);
    expect(success.headers.get("cache-control")).toContain("s-maxage=300");
    read.mockRejectedValueOnce(
      new Error("synthetic-secret SELECT private-driver"),
    );
    await safeFailure(
      await handler(request(`/api/nfl/${name}/123`), params("123")),
      503,
    );
  });
}
test("profiles reject unknown and repeated query arguments before storage", async () => {
  for (const handler of [player, team]) {
    await safeFailure(
      await handler(
        request("/api/nfl/players/123?season=2025&season=2026"),
        params("123"),
      ),
      400,
    );
  }
  await safeFailure(
    await game(request("/api/nfl/games/123?season=2025"), params("123")),
    400,
  );
  expect(store.getPlayerProfile).not.toHaveBeenCalled();
  expect(store.getTeamProfile).not.toHaveBeenCalled();
  expect(store.getGameProfile).not.toHaveBeenCalled();
});
test("cron fails closed for missing, malformed, oversized and incorrect bearer secrets", async () => {
  for (const secret of [undefined, "synthetic-secret"]) {
    if (secret) process.env.CRON_SECRET = secret;
    for (const auth of [
      undefined,
      "",
      "synthetic-secret",
      "bearer synthetic-secret",
      "Bearer wrong",
      "Bearer synthetic-secret-extra",
      "x".repeat(4097),
    ]) {
      await safeFailure(await cron(request("/api/cron/nfl", auth)), 401);
    }
  }
  expect(importer).not.toHaveBeenCalled();
  expect(historical).not.toHaveBeenCalled();
});
test("valid cron authorization alone NEVER enables writes; both operator gates are required", async () => {
  process.env.CRON_SECRET = "synthetic-secret";
  for (const [enabled, database] of [
    [undefined, undefined],
    ["false", "my_db"],
    ["1", "my_db"],
    ["true", undefined],
    ["true", "other_db"],
  ]) {
    if (enabled === undefined) delete process.env.FOOTBALL_IMPORT_ENABLED;
    else process.env.FOOTBALL_IMPORT_ENABLED = enabled;
    if (database === undefined) delete process.env.FOOTBALL_CONFIRM_DATABASE;
    else process.env.FOOTBALL_CONFIRM_DATABASE = database;
    const response = await cron(
      request("/api/cron/nfl", "Bearer synthetic-secret"),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ code: "IMPORT_DISABLED" });
  }
  expect(importer).not.toHaveBeenCalled();
  expect(historical).not.toHaveBeenCalled();
});
test("explicitly enabled cron calls only the fake importer with bounded batches and sanitizes conflicts", async () => {
  process.env.CRON_SECRET = "synthetic-secret";
  process.env.FOOTBALL_IMPORT_ENABLED = "true";
  process.env.FOOTBALL_CONFIRM_DATABASE = "my_db";
  const response = await cron(
    request("/api/cron/nfl", "Bearer synthetic-secret"),
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(importer).toHaveBeenCalledTimes(3);
  expect(importer.mock.calls[0][0]).toMatchObject({
    maxGames: 6,
    resume: true,
    recent: true,
  });
  expect(importer.mock.calls[2][0]).toMatchObject({
    from: 1922,
    to: 1922,
    maxGames: 2,
  });
  expect(maxDuration).toBe(240);
  importer.mockRejectedValueOnce(new NflError("IMPORT_CONFLICT", 409));
  await safeFailure(
    await cron(request("/api/cron/nfl", "Bearer synthetic-secret")),
    409,
  );
});
test("cache invalidation requires exact authorization and never imports data", async () => {
  await safeFailure(await revalidate(request("/api/nfl/revalidate")), 401);
  process.env.CRON_SECRET = "synthetic-secret";
  for (const auth of [
    "Bearer wrong",
    "bearer synthetic-secret",
    "x".repeat(4097),
  ]) {
    await safeFailure(
      await revalidate(request("/api/nfl/revalidate", auth)),
      401,
    );
  }
  expect(invalidate).not.toHaveBeenCalled();
  const response = await revalidate(
    request("/api/nfl/revalidate", "Bearer synthetic-secret"),
  );
  expect(await response.json()).toEqual({ revalidated: true });
  expect(invalidate).toHaveBeenCalledWith("football", { expire: 0 });
  expect(importer).not.toHaveBeenCalled();
});
