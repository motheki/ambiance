import {
  expect as baseExpect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import type { NflDataset, NflGame, NflPlayer } from "../../src/lib/nfl-types";

const expect = baseExpect.configure({ timeout: 20_000 });
test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: "block",
  trace: "off",
  video: "off",
  screenshot: "off",
});
test.describe.configure({ retries: 0 });
// Each test gets a fresh browser context. Allow a real, single WASM initialization,
// not retries, artificial sleeps, mocked datasets, or a silently passing fallback.
test.setTimeout(120_000);
const blocked = new WeakMap<Page, number>();

test.beforeEach(async ({ context, page, baseURL }) => {
  const frontend = new URL(baseURL!);
  expect(frontend.protocol).toBe("http:");
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(frontend.hostname);
  blocked.set(page, 0);
  await context.addInitScript(() => {
    const original = Storage.prototype.setItem;
    const state = Object.assign(window, { privateStorageWrites: 0 });
    Storage.prototype.setItem = function (key, value) {
      if (
        this === localStorage &&
        /draft|capability|credential|token/i.test(key)
      ) {
        state.privateStorageWrites++;
      }
      return original.call(this, key, value);
    };
  });
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const sameOrigin = url.origin === frontend.origin;
    const allowed =
      ["GET", "HEAD"].includes(request.method()) &&
      (sameOrigin
        ? !url.pathname.startsWith("/api/") || url.pathname === "/api/nfl"
        : request.method() === "GET" && request.resourceType() === "image");
    if (!allowed) {
      blocked.set(page, blocked.get(page)! + 1);
      await route.abort();
      return;
    }
    await route.fallback();
  });
});

test.afterEach(async ({ page, context, baseURL }) => {
  expect(
    blocked.get(page),
    "No browser writes, retired APIs, cron, or external API calls",
  ).toBe(0);
  for (const tab of context.pages()) {
    if (new URL(tab.url()).origin !== new URL(baseURL!).origin) continue;
    expect(
      await tab.evaluate(() => ({
        writes: Reflect.get(window, "privateStorageWrites"),
        privateKeys: Object.keys(localStorage).some((key) =>
          /draft|capability|credential|token/i.test(key),
        ),
      })),
    ).toEqual({ writes: 0, privateKeys: false });
    await expect(
      tab.getByRole("button", {
        name: /draft|log\s?in|sign\s?in|sign\s?up|undo pick|save backup|restore/i,
      }),
    ).toHaveCount(0);
    await expect(
      tab.getByRole("link", {
        name: /draft room|log\s?in|sign\s?in|sign\s?up/i,
      }),
    ).toHaveCount(0);
  }
});

async function dataset(
  request: APIRequestContext,
  season = 2025,
): Promise<NflDataset> {
  const response = await request.get(`/api/nfl?season=${season}`, {
    maxRedirects: 0,
  });
  expect(response.status()).toBe(200);
  const data = (await response.json()) as NflDataset;
  expect(data).not.toBeNull();
  expect(data.schemaVersion).toBe(1);
  expect(data.season).toBe(season);
  expect(data.players.length).toBeGreaterThan(50);
  expect(data.teams.length).toBeGreaterThan(0);
  expect(data.games.length).toBeGreaterThan(0);
  expect(data.players.every((player) => player.season === season)).toBe(true);
  expect(data.games.every((game) => game.season === season)).toBe(true);
  return data;
}
const number = (value: number | null) =>
  value === null
    ? "—"
    : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .trim();
const binary = (a: string, b: string) =>
  Buffer.compare(Buffer.from(a), Buffer.from(b));
type Sort =
  "rating" | "passingYards" | "rushingYards" | "receivingYards" | "name";
// Independent test oracle over the public HTTP dataset; never import production
// search/fallback functions or infer the expected population from rendered rows.
function sorted(players: NflPlayer[], sort: Sort = "rating") {
  return [...players].sort((a, b) => {
    const left = a[sort];
    const right = b[sort];
    const primary =
      sort === "name"
        ? binary(normalize(a.name), normalize(b.name))
        : left === null
          ? right === null
            ? 0
            : 1
          : right === null
            ? -1
            : Number(right) - Number(left);
    return (
      primary ||
      binary(normalize(a.name), normalize(b.name)) ||
      binary(a.id, b.id)
    );
  });
}
function searched(players: NflPlayer[], query: string) {
  const tokens = normalize(query).split(" ").filter(Boolean);
  return players.filter((player) =>
    tokens.every((token) =>
      normalize(
        `${player.name} ${player.team ?? ""} ${player.position}`,
      ).includes(token),
    ),
  );
}
const results = (page: Page) =>
  page.getByRole("region", { name: "Player explorer", exact: true });
const rows = (page: Page) => results(page).locator("tbody tr");
const search = (page: Page) =>
  page.getByRole("searchbox", {
    name: "Search players by name, team, or position",
    exact: true,
  });
async function wasm(page: Page) {
  await expect(
    page.getByText("DuckDB local search", { exact: true }),
  ).toBeVisible({ timeout: 90_000 });
  await expect(
    page.getByText("Local search · fallback", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Local search is running in compatibility mode", {
      exact: true,
    }),
  ).toHaveCount(0);
}
async function openExplorer(page: Page, season = 2025) {
  await page.goto(`/?season=${season}`);
  await expect(page.getByTestId("nfl-content")).toBeVisible();
  await wasm(page);
}
async function expectPlayers(page: Page, expected: NflPlayer[], offset = 0) {
  const visible = expected.slice(offset, offset + 25);
  const summary = expected.length
    ? `${number(offset + 1)}–${number(Math.min(offset + 25, expected.length))} of ${number(expected.length)} players`
    : "0 players";
  await expect(
    results(page).getByRole("status").filter({ hasText: summary }),
  ).toHaveText(summary);
  await expect(rows(page)).toHaveCount(visible.length);
  await expect(rows(page).getByRole("link")).toHaveText(
    visible.map((player) => player.name),
  );
  for (let index = 0; index < visible.length; index++) {
    const player = visible[index];
    await expect(rows(page).nth(index).getByRole("cell")).toHaveText([
      player.name,
      player.team ?? "—",
      player.position,
      number(player.games),
      number(player.passingYards),
      number(player.rushingYards),
      number(player.receivingYards),
      number(player.rating),
    ]);
    await expect(rows(page).nth(index).getByRole("link")).toHaveAttribute(
      "href",
      `/players/${encodeURIComponent(player.id)}?season=${player.season}`,
    );
  }
  await wasm(page);
}
async function positionFilter(page: Page, position: string) {
  const select = page.getByRole("combobox", { name: "Position", exact: true });
  if (await select.count()) await select.selectOption(position);
  else
    await page
      .getByRole("group", { name: "Position", exact: true })
      .getByRole("button", {
        name: position === "all" ? "All" : position,
        exact: true,
      })
      .click();
}
const cardWithHeading = (page: Page, name: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
async function definition(container: Locator, label: string, value: string) {
  await expect(
    container
      .locator("dl > div")
      .filter({ has: container.page().getByText(label, { exact: true }) })
      .locator("dd"),
  ).toHaveText(value);
}

test("real WASM search treats names, teams, positions, quotes, percent and underscore literally", async ({
  page,
  request,
}) => {
  const data = await dataset(request);
  await openExplorer(page);
  const player = data.players.find(
    (item) => item.team && item.name.includes(" "),
  )!;
  expect(player).toBeDefined();
  const queries = [
    `  ${player.name.toUpperCase()}  `,
    player.team!,
    player.position,
    `${player.team} ${player.position}`,
    "'",
    '"',
    "%",
    "_",
    "' OR 1=1 --",
    "'; DROP TABLE nfl_players; --",
  ];
  for (const query of queries) {
    await search(page).fill(query);
    await expectPlayers(page, sorted(searched(data.players, query)));
  }
  await search(page).fill("no-such-public-player-9e21c");
  await expectPlayers(page, []);
  await expect(
    page.getByText("No players found", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect(search(page)).toHaveValue("");
  await expectPlayers(page, sorted(data.players));
  await search(page).fill(player.name);
  await expectPlayers(page, sorted(searched(data.players, player.name)));
});

test("pagination uses independent dataset totals and 25 rows, with team and position intersections", async ({
  page,
  request,
}) => {
  const data = await dataset(request);
  const expected = sorted(data.players);
  await openExplorer(page);
  await expect(
    page.getByText(`${number(data.players.length)} players in this snapshot`, {
      exact: true,
    }),
  ).toBeVisible();
  await expectPlayers(page, expected);
  await expect(
    page.getByRole("button", { name: "Previous", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expectPlayers(page, expected, 25);
  await page.getByRole("button", { name: "Previous", exact: true }).click();
  await expectPlayers(page, expected);
  const player = data.players.find(
    (item) => item.team && item.position === "QB",
  )!;
  expect(player).toBeDefined();
  await page.getByLabel("Team", { exact: true }).selectOption(player.team!);
  await expectPlayers(
    page,
    sorted(data.players.filter((item) => item.team === player.team)),
  );
  await positionFilter(page, player.position);
  const intersection = data.players.filter(
    (item) => item.team === player.team && item.position === player.position,
  );
  expect(intersection.length).toBeGreaterThan(0);
  await expectPlayers(page, sorted(intersection));
  await search(page).fill("no-such-public-player-9e21c");
  await expectPlayers(page, []);
  await page
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await expect(search(page)).toHaveValue("");
  await expect(page.getByLabel("Team", { exact: true })).toHaveValue("all");
  await expectPlayers(page, expected);
});

test("all numeric sorts place real null values last across page boundaries; name sort is A–Z", async ({
  page,
  request,
}) => {
  const data = await dataset(request);
  await openExplorer(page);
  for (const sort of [
    "rating",
    "passingYards",
    "rushingYards",
    "receivingYards",
  ] as const) {
    // A real team keeps exhaustive pagination bounded while exercising non-null
    // and null rows together. Fail rather than silently skip missing coverage.
    const team = data.teams.find((item) => {
      const players = data.players.filter((player) => player.team === item.id);
      return (
        players.length > 25 &&
        players.length <= 100 &&
        players.some((player) => player[sort] === null) &&
        players.some((player) => player[sort] !== null)
      );
    });
    expect(
      team,
      `Real team with both available and missing ${sort}`,
    ).toBeDefined();
    const expected = sorted(
      data.players.filter((player) => player.team === team!.id),
      sort,
    );
    await page.getByLabel("Team", { exact: true }).selectOption(team!.id);
    await page.getByLabel("Sort by", { exact: true }).selectOption(sort);
    for (let offset = 0; offset < expected.length; offset += 25) {
      await expectPlayers(page, expected, offset);
      if (offset + 25 < expected.length)
        await page.getByRole("button", { name: "Next", exact: true }).click();
    }
    await expect(
      page.getByRole("button", { name: "Next", exact: true }),
    ).toBeDisabled();
  }
  await page.getByLabel("Team", { exact: true }).selectOption("all");
  await page.getByLabel("Sort by", { exact: true }).selectOption("name");
  await expectPlayers(page, sorted(data.players, "name"));
});

test("2025 and 2026 selection changes actual player statistics, not just a season label", async ({
  page,
  request,
}) => {
  const previous = await dataset(request, 2025);
  const current = await dataset(request, 2026);
  const changed = current.players.find((player) => {
    const old = previous.players.find((item) => item.id === player.id);
    return (
      old &&
      [
        "team",
        "games",
        "passingYards",
        "rushingYards",
        "receivingYards",
        "rating",
      ].some(
        (key) => old[key as keyof NflPlayer] !== player[key as keyof NflPlayer],
      )
    );
  });
  expect(
    changed,
    "The real snapshots must differ beyond season metadata",
  ).toBeDefined();
  await openExplorer(page, 2025);
  await search(page).fill(changed!.name);
  await expectPlayers(page, sorted(searched(previous.players, changed!.name)));
  await page.getByLabel("Season", { exact: true }).selectOption("2026");
  await expect(page).toHaveURL(/\/?\?season=2026$/);
  await expect(page.getByLabel("Season", { exact: true })).toHaveValue("2026");
  await expect(search(page)).toHaveValue("");
  await expectPlayers(page, sorted(current.players));
  await search(page).fill(changed!.name);
  await expectPlayers(page, sorted(searched(current.players, changed!.name)));
  await page.getByLabel("Season", { exact: true }).selectOption("2025");
  await expect(page).toHaveURL(/\/?\?season=2025$/);
  await expectPlayers(page, sorted(previous.players));
});

for (const season of [2025, 2026]) {
  test(`player profile biography, statistics and latest team scores match the public API for ${season}`, async ({
    page,
    request,
  }) => {
    const data = await dataset(request, season);
    const player = sorted(data.players).find(
      (item) =>
        item.team &&
        data.games.some(
          (game) =>
            (game.homeTeam === item.team || game.awayTeam === item.team) &&
            game.homeScore !== null &&
            game.awayScore !== null,
        ),
    )!;
    expect(player).toBeDefined();
    await openExplorer(page, season);
    await search(page).fill(player.name);
    await expectPlayers(page, sorted(searched(data.players, player.name)));
    await rows(page)
      .locator(
        `a[href="/players/${encodeURIComponent(player.id)}?season=${season}"]`,
      )
      .click();
    await expect(page.getByTestId("player-content")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: player.name, exact: true }),
    ).toBeVisible();
    const teamName =
      data.teams.find((item) => item.id === player.team)?.name ??
      player.team ??
      "No team listed";
    const details = cardWithHeading(page, "Player details");
    for (const [label, value] of [
      ["Team", teamName],
      ["Position", player.position],
      ["Jersey", player.jersey === null ? "—" : `#${player.jersey}`],
      ["Height", player.height ?? "—"],
      ["Weight", player.weight === null ? "—" : `${number(player.weight)} lb`],
      ["College", player.college ?? "—"],
      ["Roster status", player.status ?? "—"],
    ])
      await definition(details, label, value);
    for (const [group, stats] of [
      [
        "Passing",
        [
          ["Passing yards", player.passingYards],
          ["Touchdowns", player.passingTds],
          ["Interceptions", player.interceptions],
        ],
      ],
      [
        "Rushing",
        [
          ["Rushing yards", player.rushingYards],
          ["Touchdowns", player.rushingTds],
        ],
      ],
      [
        "Receiving",
        [
          ["Receiving yards", player.receivingYards],
          ["Touchdowns", player.receivingTds],
          ["Receptions", player.receptions],
          ["Targets", player.targets],
        ],
      ],
    ] as const)
      for (const [label, value] of stats)
        await definition(cardWithHeading(page, group), label, number(value));
    await expect(
      page.getByText(`${number(player.games)} games recorded`, { exact: true }),
    ).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: player.name, exact: true })
        .getByText("Position-percentile rating", { exact: true })
        .locator("..")
        .locator(":scope > span")
        .first(),
    ).toHaveText(number(player.rating));
    await expect(
      page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByText("Fantasy points", { exact: true }) })
        .getByText(number(player.fantasyPoints), { exact: true }),
    ).toBeVisible();
    const games = data.games
      .filter(
        (game) =>
          (game.homeTeam === player.team || game.awayTeam === player.team) &&
          game.homeScore !== null &&
          game.awayScore !== null,
      )
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);
    const scoreRows = cardWithHeading(page, "Latest team results").locator(
      "tbody tr",
    );
    await expect(scoreRows).toHaveCount(games.length);
    for (let index = 0; index < games.length; index++) {
      const game = games[index];
      await expect(scoreRows.nth(index).getByRole("cell")).toHaveText([
        `${game.week} · ${game.seasonType}`,
        game.date.slice(0, 10) || "—",
        `${game.awayTeam} at ${game.homeTeam}`,
        `${number(game.awayScore)} – ${number(game.homeScore)}`,
      ]);
    }
  });
}

test("team conference, division and name filters preserve API roster counts and scored W–L–T", async ({
  page,
  request,
}) => {
  const data = await dataset(request);
  await page.goto("/teams?season=2025");
  const content = page.getByTestId("teams-content");
  await expect(content).toBeVisible();
  await expect(content.getByRole("status")).toHaveText(
    `${data.teams.length} of ${data.teams.length} teams`,
  );
  const conferences = [
    ...new Set(
      data.teams.flatMap((item) => (item.conference ? [item.conference] : [])),
    ),
  ].sort();
  const team = data.teams.find(
    (item) => item.conference === conferences[0] && item.division,
  )!;
  expect(team).toBeDefined();
  const group = page.getByRole("group", { name: "Conference", exact: true });
  await group.getByRole("button", { name: "All", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  const conferenceButton = group.getByRole("button", {
    name: team.conference!,
    exact: true,
  });
  await expect(conferenceButton).toBeFocused();
  await page.keyboard.press("Space");
  await expect(conferenceButton).toHaveAttribute("aria-pressed", "true");
  const conference = data.teams.filter(
    (item) => item.conference === team.conference,
  );
  await expect(content.getByRole("status")).toHaveText(
    `${conference.length} of ${data.teams.length} teams`,
  );
  await page
    .getByLabel("Division", { exact: true })
    .selectOption(team.division!);
  const division = conference.filter((item) => item.division === team.division);
  await expect(content.getByRole("heading", { level: 2 })).toHaveText(
    division
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((item) => item.name),
  );
  await page
    .getByRole("searchbox", { name: "Find a team", exact: true })
    .fill(team.name);
  await expect(content.getByRole("heading", { level: 2 })).toHaveText([
    team.name,
  ]);
  const card = cardWithHeading(page, team.name);
  const roster = data.players
    .filter((player) => player.team === team.id)
    .sort((a, b) => a.name.localeCompare(b.name));
  await definition(card, "Players in snapshot", String(roster.length));
  await expect(card.locator("li a")).toHaveText(
    roster.slice(0, 3).map((player) => `${player.name}${player.position}`),
  );
  const games = data.games.filter(
    (game) =>
      (game.homeTeam === team.id || game.awayTeam === team.id) &&
      game.homeScore !== null &&
      game.awayScore !== null,
  );
  const record = [0, 0, 0];
  for (const game of games) {
    const margin =
      game.homeTeam === team.id
        ? game.homeScore! - game.awayScore!
        : game.awayScore! - game.homeScore!;
    record[margin > 0 ? 0 : margin < 0 ? 1 : 2]++;
  }
  await definition(
    card,
    "Recorded W–L–T",
    games.length ? record.join("–") : "—",
  );
  await expect(card).toContainText(
    `${games.length} scored games in this snapshot`,
  );
  await page
    .getByRole("searchbox", { name: "Find a team" })
    .fill("no-such-team-9e21c");
  await expect(page.getByText("No teams found", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await expect(content.getByRole("status")).toHaveText(
    `${data.teams.length} of ${data.teams.length} teams`,
  );
});

async function expectGames(
  page: Page,
  data: NflDataset,
  games: NflGame[],
  offset = 0,
) {
  const content = page.getByTestId("games-content");
  const expected = [...games].sort(
    (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
  );
  await expect(content.getByRole("status")).toHaveText(
    `${games.length} matching games · most recent dates first`,
  );
  const cards = content.locator('[data-slot="card"]');
  await expect(cards).toHaveCount(expected.slice(offset, offset + 24).length);
  for (const [index, game] of expected.slice(offset, offset + 24).entries()) {
    const card = cards.nth(index);
    await expect(card.getByRole("heading", { level: 2 })).toHaveText(
      `${game.awayTeam} at ${game.homeTeam}, ${game.date.slice(0, 10) || "Date unavailable"}`,
    );
    await expect(card.locator("dd")).toHaveText([
      String(game.awayScore ?? "—"),
      String(game.homeScore ?? "—"),
    ]);
    await expect(card).toContainText(`Week ${game.week} · ${game.seasonType}`);
    await expect(card).toContainText(
      game.homeScore !== null && game.awayScore !== null
        ? "Score reported"
        : "Score unavailable",
    );
    for (const id of [game.awayTeam, game.homeTeam])
      await expect(card).toContainText(
        data.teams.find((team) => team.id === id)?.name ?? id,
      );
  }
}

test("games pagination and team/week/type/score filters show only real schedule scores", async ({
  page,
  request,
}) => {
  const data = await dataset(request, 2026);
  await page.goto("/games?season=2026");
  await expect(page.getByTestId("games-content")).toBeVisible();
  await expectGames(page, data, data.games);
  expect(data.games.length).toBeGreaterThan(24);
  await page
    .getByRole("navigation", { name: "Game results pages" })
    .getByRole("button", { name: "Next", exact: true })
    .click();
  await expectGames(page, data, data.games, 24);
  const game = data.games.find(
    (item) => item.homeScore !== null && item.awayScore !== null,
  )!;
  expect(game).toBeDefined();
  await page.getByLabel("Team", { exact: true }).selectOption(game.homeTeam);
  const teamGames = data.games.filter(
    (item) =>
      item.homeTeam === game.homeTeam || item.awayTeam === game.homeTeam,
  );
  await expectGames(page, data, teamGames);
  await page
    .getByLabel("Season type", { exact: true })
    .selectOption(game.seasonType);
  const typed = teamGames.filter((item) => item.seasonType === game.seasonType);
  await expectGames(page, data, typed);
  await page
    .getByLabel("Week", { exact: true })
    .selectOption(String(game.week));
  const week = typed.filter((item) => item.week === game.week);
  await expectGames(page, data, week);
  const scoreStatus = page.getByRole("group", {
    name: "Score status",
    exact: true,
  });
  await scoreStatus
    .getByRole("button", { name: "Scored", exact: true })
    .click();
  await expectGames(
    page,
    data,
    week.filter((item) => item.homeScore !== null && item.awayScore !== null),
  );
  await page
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await scoreStatus
    .getByRole("button", { name: "Unscored", exact: true })
    .click();
  await expectGames(
    page,
    data,
    data.games.filter(
      (item) => item.homeScore === null || item.awayScore === null,
    ),
  );
  // Derive a genuinely empty combination instead of fabricating a schedule.
  const empty = data.games.find(
    (item) =>
      !data.games.some(
        (candidate) =>
          candidate.week === item.week &&
          candidate.seasonType === item.seasonType &&
          (candidate.homeTeam === game.homeTeam ||
            candidate.awayTeam === game.homeTeam),
      ),
  );
  expect(empty, "A real bye/off-week combination").toBeDefined();
  await page
    .getByRole("button", { name: "Reset filters", exact: true })
    .click();
  await page.getByLabel("Team", { exact: true }).selectOption(game.homeTeam);
  await page
    .getByLabel("Season type", { exact: true })
    .selectOption(empty!.seasonType);
  await page
    .getByLabel("Week", { exact: true })
    .selectOption(String(empty!.week));
  await expectGames(page, data, []);
  await expect(page.getByText("No games found", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "Show all games", exact: true })
    .click();
  await expectGames(page, data, data.games);
});

test("public API exposes only the NFL projection; invalid seasons, unauthenticated cron and retired reads fail closed", async ({
  request,
}) => {
  const keys = (value: object, expected: string) =>
    expect(Object.keys(value).sort()).toEqual(expected.split(" ").sort());
  for (const season of [2025, 2026]) {
    const data = await dataset(request, season);
    keys(
      data,
      "schemaVersion season seasons updatedAt sources players teams games",
    );
    for (const player of data.players)
      keys(
        player,
        "id name position team jersey height weight college headshot status season games passingYards passingTds interceptions rushingYards rushingTds receivingYards receivingTds receptions targets fantasyPoints rating",
      );
    for (const team of data.teams)
      keys(team, "id name conference division logo");
    for (const game of data.games)
      keys(
        game,
        "id season week seasonType date awayTeam homeTeam awayScore homeScore",
      );
    for (const source of data.sources) {
      keys(source, "name url retrievedAt rows license");
      const url = new URL(source.url);
      expect(url.protocol).toBe("https:");
      expect(url.username + url.password).toBe("");
      expect(
        [...url.searchParams.keys()].some((key) =>
          /token|secret|key|credential/i.test(key),
        ),
      ).toBe(false);
    }
  }
  for (const query of [
    "season=2024",
    "season=2027",
    "season=",
    "season=2025x",
    "season=2025&season=2026",
    "season=%27%20OR%201%3D1--",
  ]) {
    const response = await request.get(`/api/nfl?${query}`, {
      maxRedirects: 0,
    });
    expect(response.status()).toBe(400);
  }
  // No environment credentials are read or sent. This GET must not import data.
  const cron = await request.get("/api/cron/nfl", {
    maxRedirects: 0,
    headers: { authorization: "" },
  });
  expect(cron.status()).toBe(401);
  expect(await cron.json()).toEqual({ code: "UNAUTHORIZED" });
  for (const name of ["draft", "board"]) {
    const response = await request.get(`/api/${name}`, { maxRedirects: 0 });
    expect(response.status()).toBe(410);
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(await response.json()).toEqual({
      code: "GONE",
      message: `The public ${name} API has been retired.`,
    });
  }
  // All seven retired HTTP method exports are exercised directly in the unit
  // suite, never by sending browser/remote mutations.
});

const routes = [
  ["/", "Players", "nfl-content"],
  ["/teams", "Teams", "teams-content"],
  ["/games", "Games", "games-content"],
  ["/sources", "Sources", "sources-content"],
  ["/methodology", "Methodology", "methodology-content"],
] as const;

test("navigation uses real anchors and keyboard-visible focus with no account/draft controls", async ({
  page,
}) => {
  await page.goto("/sources");
  await expect(page.getByTestId("sources-content")).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content", exact: true });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await expect(skip).toHaveAttribute("href", "#main-content");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main-content$/);
  const nav = page.getByRole("navigation", {
    name: "Main navigation",
    exact: true,
  });
  for (const [path, label, marker] of routes) {
    const link = nav.getByRole("link", { name: label, exact: true });
    await expect(link).toHaveJSProperty("tagName", "A");
    await expect(link).toHaveAttribute("href", path);
    const unfocusedShadow = await link.evaluate(
      (element) => getComputedStyle(element).boxShadow,
    );
    await link.focus();
    await expect(link).toBeFocused();
    expect(
      await link.evaluate((element) => element.matches(":focus-visible")),
    ).toBe(true);
    // Base UI may use a Tailwind ring instead of a CSS outline; both are valid.
    await expect
      .poll(() =>
        link.evaluate((element, before) => {
          const style = getComputedStyle(element);
          return (
            (style.outlineStyle !== "none" &&
              parseFloat(style.outlineWidth) > 0) ||
            (style.boxShadow !== "none" && style.boxShadow !== before)
          );
        }, unfocusedShadow),
      )
      .toBe(true);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new URL(path, page.url()).href);
    await expect(page.getByTestId(marker)).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  }
});

test("player search and clear are reachable and operable with only the keyboard", async ({
  page,
  request,
}) => {
  const data = await dataset(request);
  await openExplorer(page);
  // Start at the document, not programmatic search.focus(), to prove tab order.
  for (let index = 0; index < 30; index++) {
    await page.keyboard.press("Tab");
    if (
      await search(page).evaluate(
        (element) => document.activeElement === element,
      )
    )
      break;
  }
  await expect(search(page)).toBeFocused();
  expect(
    await search(page).evaluate((element) => element.matches(":focus-visible")),
  ).toBe(true);
  await page.keyboard.type("no-such-keyboard-player-9e21c");
  await expectPlayers(page, []);
  await page.keyboard.press("Tab");
  const clear = page.getByRole("button", { name: "Clear search", exact: true });
  await expect(clear).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(search(page)).toHaveValue("");
  await expectPlayers(page, sorted(data.players));
});

for (const scheme of ["light", "dark"] as const) {
  test(`prefers-color-scheme ${scheme} applies and changes live without reloading`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await openExplorer(page);
    await search(page).fill("no-such-public-player-theme");
    await expectPlayers(page, []);
    const colors = () =>
      page.evaluate(() => ({
        background: getComputedStyle(document.body).backgroundColor,
        foreground: getComputedStyle(document.body).color,
      }));
    await expect(page.locator("html")).toHaveCSS("color-scheme", scheme);
    const before = await colors();
    expect(before.background).not.toBe(before.foreground);
    const timeOrigin = await page.evaluate(() => performance.timeOrigin);
    const other = scheme === "light" ? "dark" : "light";
    await page.emulateMedia({ colorScheme: other });
    await expect(page.locator("html")).toHaveCSS("color-scheme", other);
    await expect.poll(colors).not.toEqual(before);
    const after = await colors();
    expect(after.background).not.toBe(before.background);
    expect(after.foreground).not.toBe(before.foreground);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
    await expect(search(page)).toHaveValue("no-such-public-player-theme");
    await expectPlayers(page, []);
    await page.emulateMedia({ colorScheme: scheme });
    await expect.poll(colors).toEqual(before);
  });
}

for (const path of [
  "/",
  "/teams",
  "/games",
  "/sources",
  "/methodology",
  "/players/:id",
  "/__missing_public_page__",
]) {
  test(`375px mobile contains ${path}, including horizontal table scrolling`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    let href = `${path}?season=2025`;
    if (path === "/players/:id") {
      const data = await dataset(request);
      const player = data.players.find(
        (item) =>
          item.team &&
          data.games.some(
            (game) =>
              (game.homeTeam === item.team || game.awayTeam === item.team) &&
              game.homeScore !== null &&
              game.awayScore !== null,
          ),
      )!;
      expect(player).toBeDefined();
      href = `/players/${encodeURIComponent(player.id)}?season=2025`;
    }
    await page.goto(href);
    const marker =
      path === "/players/:id"
        ? "player-content"
        : (routes.find((route) => route[0] === path)?.[2] ?? "nfl-not-found");
    await expect(page.getByTestId(marker)).toBeVisible();
    if (path === "/") {
      await wasm(page);
      await expect(rows(page)).toHaveCount(25);
    }
    const noOverflow = async () =>
      expect(
        await page.evaluate(() => ({
          content: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        })),
      ).toEqual({ content: 375, viewport: 375 });
    await noOverflow();
    const containers = page
      .getByTestId(marker)
      .locator('[data-slot="table-container"]');
    if (path === "/" || path === "/players/:id")
      expect(await containers.count()).toBeGreaterThan(0);
    for (const container of await containers.all()) {
      const box = await container.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(375);
      await expect(container).toHaveCSS("overflow-x", "auto");
      const overflow = await container.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      );
      if (path === "/")
        expect(
          overflow,
          "The wide player table must scroll inside its container",
        ).toBe(true);
      if (overflow) {
        await container.evaluate((element) => {
          element.scrollLeft = element.scrollWidth;
        });
        expect(
          await container.evaluate((element) => element.scrollLeft),
        ).toBeGreaterThan(0);
        await noOverflow();
      }
    }
  });
}

for (const path of [
  "/__missing_public_page__",
  "/players/not-a-real-public-id?season=2025",
  "/?season=2024",
]) {
  test(`not-found recovery is keyboard operable for ${path}`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.getByTestId("nfl-not-found")).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "Page, player, or season not found.",
        exact: true,
      }),
    ).toBeVisible();
    const back = page.getByRole("link", {
      name: "Back to NFL explorer",
      exact: true,
    });
    await expect(back).toHaveJSProperty("tagName", "A");
    await expect(back).toHaveAttribute("href", "/");
    await back.focus();
    await expect(back).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new URL("/", page.url()).href);
    await expect(page.getByTestId("nfl-content")).toBeVisible();
  });
}

test("not-found season shortcuts recover from invalid same-path queries", async ({
  page,
}) => {
  for (const season of [2025, 2026]) {
    await page.goto("/?season=2024");
    await expect(page.getByTestId("nfl-not-found")).toBeVisible();
    const shortcut = page.getByRole("link", {
      name: `${season} season`,
      exact: true,
    });
    await shortcut.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(
      new URL(`/?season=${season}`, page.url()).href,
    );
    await expect(page.getByTestId("nfl-content")).toBeVisible();
    await expect(
      page.getByText(`NFL / ${season} season`, { exact: true }),
    ).toBeVisible();
  }
});

test("source provenance and methodology counts reflect the selected API snapshot", async ({
  page,
  request,
}) => {
  const data = await dataset(request);
  await page.goto("/sources?season=2025");
  await expect(page.getByTestId("sources-content")).toBeVisible();
  await expect(page.getByTestId("nfl-as-of").locator("time")).toHaveAttribute(
    "datetime",
    data.updatedAt,
  );
  await expect(page.getByTestId("nfl-source")).toHaveCount(data.sources.length);
  for (const source of data.sources) {
    const card = page.getByTestId("nfl-source").filter({
      has: page.getByRole("heading", { name: source.name, exact: true }),
    });
    await expect(
      card.getByRole("link", { name: source.url, exact: true }),
    ).toHaveAttribute("href", new URL(source.url).href);
    await definition(card, "Raw rows landed", number(source.rows));
    await expect(card.locator("time")).toHaveAttribute(
      "datetime",
      source.retrievedAt,
    );
    await expect(card).toContainText(`License: ${source.license}`);
  }
  await page.goto("/methodology?season=2025");
  await expect(page.getByTestId("methodology-content")).toBeVisible();
  await expect(page.getByTestId("nfl-as-of")).toContainText(
    `${number(data.players.length)} players · ${number(data.players.filter((player) => player.rating !== null).length)} with a production percentile.`,
  );
  await expect(page.getByTestId("nfl-as-of").locator("time")).toHaveAttribute(
    "datetime",
    data.updatedAt,
  );
});
