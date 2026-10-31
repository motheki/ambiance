import { expect, test } from "@playwright/test";

// Read-only production-server checks. These require a populated ESPN warehouse;
// no test imports data, enables cron, retries a mutation, or accepts a fallback.
test("published data uses direct ESPN identities and explicit coverage", async ({
  request,
}) => {
  const response = await request.get("/api/nfl", { maxRedirects: 0 });
  expect(response.status()).toBe(200);
  const data = await response.json();
  expect(data).not.toBeNull();
  expect(data.schemaVersion).toBe(1);
  expect(data.seasons).toContain(data.season);
  expect(data.players.length).toBeGreaterThan(0);
  expect(data.games.length).toBeGreaterThan(0);
  expect(data.coverage).toBeInstanceOf(Array);
  for (const item of [...data.players, ...data.teams, ...data.games]) {
    expect(item.id).toMatch(/^\d{1,12}$/);
  }
  expect(data.sources.length).toBeGreaterThan(0);
  for (const source of data.sources) {
    const url = new URL(source.url);
    expect(url.protocol).toBe("https:");
    expect(url.hostname).toMatch(/(^|\.)espn\.com$/);
  }
  expect(JSON.stringify(data)).not.toMatch(
    /AMBIANCE_MOTHERDUCK|secret_hash|capability|nflverse/i,
  );
  expect(response.headers()["cache-control"]).toContain("s-maxage=300");
});
test("search and detail APIs agree on the published ESPN player identity", async ({
  request,
}) => {
  const response = await request.get("/api/nfl/players?query=&limit=1");
  expect(response.status()).toBe(200);
  const search = await response.json();
  expect(search.total).toBeGreaterThan(0);
  expect(search.players).toHaveLength(1);
  const player = search.players[0];
  expect(player.id).toMatch(/^\d{1,12}$/);
  const detail = await request.get(
    `/api/nfl/players/${player.id}?season=${player.season}`,
  );
  expect(detail.status()).toBe(200);
  const profile = await detail.json();
  expect(profile.player.id).toBe(player.id);
  expect(profile.player.season).toBe(player.season);
  expect(profile.sources).toBeInstanceOf(Array);
});
test("invalid public arguments are uncacheable, and cron remains unauthorized", async ({
  request,
}) => {
  for (const path of [
    "/api/nfl?season=1921",
    "/api/nfl?season=2025&season=2026",
    "/api/nfl/players?limit=0",
    "/api/nfl/players/not-an-espn-id",
    "/api/nfl/games/123?unexpected=x",
  ]) {
    const response = await request.get(path);
    expect(response.status()).toBe(400);
    expect(response.headers()["cache-control"]).toBe("no-store");
  }
  const cron = await request.get("/api/cron/nfl");
  expect(cron.status()).toBe(401);
  expect(cron.headers()["cache-control"]).toBe("no-store");
});
