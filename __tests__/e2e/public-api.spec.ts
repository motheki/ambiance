import { expect, test } from "@playwright/test";

// Read-only production-server checks. These require a published NFLverse warehouse;
// no test imports data, enables cron, or retries a mutation.
const playerId =
  /^(?:\d{2}-\d{7}|espn-\d{1,12}|pfr-[A-Za-z0-9]{1,20}|roster-[a-f0-9]{20})$/;
test("published data uses native NFLverse identities and explicit coverage", async ({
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
  for (const player of data.players) expect(player.id).toMatch(playerId);
  for (const team of data.teams) expect(team.id).toMatch(/^\d{1,12}$/);
  for (const game of data.games)
    expect(game.id).toMatch(/^\d{4}_\d{2}_[A-Z]{2,3}_[A-Z]{2,3}$/);
  expect(data.sources.length).toBeGreaterThan(0);
  for (const source of data.sources) {
    const url = new URL(source.url);
    expect(url.protocol).toBe("https:");
    expect(["github.com", "raw.githubusercontent.com"]).toContain(url.hostname);
  }
  expect(JSON.stringify(data)).not.toMatch(
    /AMBIANCE_MOTHERDUCK|secret_hash|capability/i,
  );
  expect(response.headers()["cache-control"]).toContain("s-maxage=300");
});
test("search and detail APIs agree on the published NFLverse player identity", async ({
  request,
}) => {
  const response = await request.get("/api/nfl/players?query=&limit=1");
  expect(response.status()).toBe(200);
  const search = await response.json();
  expect(search.total).toBeGreaterThan(0);
  expect(search.players).toHaveLength(1);
  const player = search.players[0];
  expect(player.id).toMatch(playerId);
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
    "/api/nfl?season=1919",
    "/api/nfl?season=2025&season=2026",
    "/api/nfl/players?limit=0",
    "/api/nfl/players/not-a-football-id",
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

test("live question endpoint agrees with native-ID player profiles", async ({
  request,
}) => {
  const response = await request.get(
    "/api/nfl/ask?question=passing%20yards%20leaders%20in%202023",
  );
  expect(response.status()).toBe(200);
  const answer = await response.json();
  expect(answer.season).toBe(2023);
  expect(answer.rows.length).toBeGreaterThan(0);
  expect(answer.rows.length).toBeLessThanOrEqual(10);
  expect(answer.sources.length).toBeGreaterThan(0);
  const leader = answer.rows[0];
  const detail = await request.get(
    `/api/nfl/players/${leader.playerId}?season=2023`,
  );
  expect(detail.status()).toBe(200);
  expect((await detail.json()).player.passingYards).toBe(leader.value);
  const unsupported = await request.get(
    "/api/nfl/ask?question=passing%20yards%20between%202020%20and%202024",
  );
  expect(unsupported.status()).toBe(400);
  expect((await unsupported.json()).code).toBe("UNSUPPORTED_QUESTION");
});

test("advanced questions agree with profiles and game details expose non-scoring plays", async ({
  request,
}) => {
  const response = await request.get(
    "/api/nfl/ask?" +
      new URLSearchParams({
        question: "Derrick Henry yards after contact in 2024",
      }),
  );
  expect(response.status()).toBe(200);
  const result = await response.json();
  expect(result.rows).toHaveLength(1);
  const detail = await request.get(
    `/api/nfl/players/${result.rows[0].playerId}?season=2024`,
  );
  const profile = await detail.json();
  expect(
    profile.metrics.find(
      (metric: { key: string }) => metric.key === result.metric.key,
    ).value,
  ).toBe(result.rows[0].value);
  const discovery = await request.get(
    "/api/nfl/ask?" + new URLSearchParams({ question: "Find AJ Brown" }),
  );
  expect((await discovery.json()).matches[0].playerId).toBe("00-0035676");
  const game = await request.get("/api/nfl/games/2025_02_NYG_DAL");
  expect(game.status()).toBe(200);
  const record = await game.json();
  expect(record.plays.length).toBeGreaterThan(100);
  expect(
    record.plays.some((play: { scoringPlay: boolean }) => !play.scoringPlay),
  ).toBe(true);
  expect(record.playerStats.length).toBeGreaterThan(20);
});

test("historical profiles and legacy links resolve without inventing season records", async ({
  request,
}) => {
  const oldLink = await request.get("/api/nfl/players/4047646?season=2023");
  expect(oldLink.status()).toBe(200);
  const ajBrown = await oldLink.json();
  expect(ajBrown.player.id).toBe("00-0035676");
  expect(ajBrown.player.height).toBe("6' 1\"");
  expect(
    ajBrown.metrics.some(
      (metric: { category: string }) => metric.category === "defensive",
    ),
  ).toBe(false);

  const search = await request.get(
    "/api/nfl/players?query=&season=1920&limit=1",
  );
  expect(search.status()).toBe(200);
  const historical = (await search.json()).players[0];
  expect(historical.id).toMatch(playerId);
  const detail = await request.get(
    `/api/nfl/players/${historical.id}?season=1920`,
  );
  expect(detail.status()).toBe(200);
  const profile = await detail.json();
  expect(profile.player.season).toBe(1920);
  expect(profile.games).toEqual([]);
  expect(profile.player.games).toBeNull();
  expect(profile.sources.length).toBeGreaterThan(0);
  const unavailable = await request.get(
    `/api/nfl/players/${historical.id}?season=2023`,
  );
  expect(unavailable.status()).toBe(200);
  const selected = await unavailable.json();
  expect(selected.seasonFallback.requested).toBe(2023);
  expect(selected.seasonFallback.selected).toBe(selected.player.season);
  expect(selected.player.season).not.toBe(2023);
});
