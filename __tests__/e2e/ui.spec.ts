import { expect, test, type Page } from "@playwright/test";
import { instant } from "@next/playwright";
import { fixtureLabel, player } from "../fixtures/ui/football";

// Only run through run-ui.mjs. Real routes use the unchanged, unconfigured facade.
// /ui-fixture/* exists solely in the ignored scratch production build.
test.skip(
  !process.env.UI_SCRATCH_DIR,
  "Use node __tests__/e2e/run-ui.mjs; never run fixture tests against a live deployment.",
);
const profiles = "/ui-fixture/profiles";
const card = (page: Page, title: string) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
const leakPattern =
  /AMBIANCE_MOTHERDUCK|secret_hash|postgres(?:ql)?:\/\/|pg\.[\w-]+-aws\.motherduck|SELECT .+ FROM|NOT_CONFIGURED|stack trace/i;
async function revealCharts(page: Page) {
  for (const viewport of await page.locator("[data-chart-viewport]").all()) {
    await viewport.scrollIntoViewIfNeeded();
    await expect(viewport.locator("svg.recharts-surface")).toHaveCount(1);
  }
}

test.beforeEach(async ({ page }) => {
  page.on("request", (request) => {
    expect(request.method(), "UI must remain read-only").toBe("GET");
    expect(request.url(), "No browser SQL/WASM assets").not.toMatch(
      /\.wasm(?:\?|$)|duckdb|motherduck/i,
    );
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    // Synthetic avatar response: never fetch a provider image in fixture tests.
    if (
      url.pathname === "/_next/image" &&
      url.searchParams.get("url")?.includes("/ambiance-test-only/")
    ) {
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="tan"/></svg>',
      });
    }
    return url.hostname === "127.0.0.1"
      ? route.continue()
      : route.abort("blockedbyclient");
  });
  page.on("pageerror", (error) => {
    throw error;
  });
  page.on("console", (message) => {
    if (
      /hydration|did not match|Minified React error|Invalid hook call/i.test(
        message.text(),
      )
    )
      throw new Error(message.text());
  });
});

test("real unconfigured APIs return private-safe, uncacheable 503s", async ({
  request,
}) => {
  for (const path of [
    "/api/nfl",
    "/api/nfl/players?limit=25",
    "/api/nfl/players/99001?season=2026",
    "/api/nfl/teams/991?season=2026",
    "/api/nfl/games/99013",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(503);
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(response.headers()["x-content-type-options"]).toBe("nosniff");
    expect(await response.json()).toEqual({
      code: "BACKEND_UNAVAILABLE",
      message: "Football data is temporarily unavailable.",
    });
  }
});

test("invalid API input is rejected before DB access; cron stays unauthorized", async ({
  request,
}) => {
  for (const path of [
    "/api/nfl?season=1919",
    "/api/nfl?season=2025&season=2026",
    "/api/nfl/players?limit=0",
    "/api/nfl/players?offset=4001",
    "/api/nfl/players/not-numeric",
    "/api/nfl/teams/991?unexpected=x",
    "/api/nfl/games/99013?unexpected=x",
  ]) {
    const response = await request.get(path);
    expect(response.status(), path).toBe(400);
    expect(response.headers()["cache-control"]).toBe("no-store");
    expect(await response.text()).not.toMatch(leakPattern);
  }
  const cron = await request.get("/api/cron/nfl");
  expect(cron.status()).toBe(401);
  expect(cron.headers()["cache-control"]).toBe("no-store");
});

for (const path of [
  "/",
  "/teams",
  "/games",
  "/players/99001?season=2026",
  "/teams/991?season=2026",
  "/games/99013",
]) {
  test(`real unavailable UI remains usable and private: ${path}`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.getByTestId("nfl-data-error")).toBeVisible();
    await expect(
      page.getByText("Data is temporarily unavailable", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Main navigation" }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText(leakPattern);
    await expect(page.locator("body")).not.toContainText(fixtureLabel);
    await expect(
      page.locator('a[href*="draft"], a[href*="login"]'),
    ).toHaveCount(0);
    expect(await page.content()).not.toMatch(leakPattern);
  });
}

test("invalid page parameters render not-found; data information remains available", async ({
  page,
}) => {
  for (const path of [
    "/players/not-numeric",
    "/teams/invalid",
    "/games/invalid",
    "/?season=1919",
    "/?season=2025&season=2026",
  ]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "Not in the playbook." }),
    ).toBeVisible();
  }
  for (const [path, heading] of [
    ["/sources", "Data sources"],
    ["/methodology", "Data sources"],
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(
      path === "/methodology" ? /\/sources#methodology$/ : /\/sources$/,
    );
    await expect(
      page.getByRole("heading", { name: heading, exact: true }),
    ).toBeVisible();
  }
});

test("stat questions display grounded answers, chart, source-native links, and recover from errors", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/api/nfl/players?*", (route) =>
    route.fulfill({ json: { players: [player], total: 1, hasMore: false } }),
  );
  const questions: URL[] = [];
  await page.route("**/api/nfl/ask?*", (route) => {
    const url = new URL(route.request().url());
    questions.push(url);
    const question = url.searchParams.get("question");
    if (question === "unsupported")
      return route.fulfill({
        status: 400,
        json: {
          code: "UNSUPPORTED_QUESTION",
          message: "Try passing yards leaders in 2023.",
        },
      });
    if (question === "unavailable")
      return route.fulfill({
        status: 503,
        json: { message: "PRIVATE INTERNAL DETAIL MUST NOT LEAK" },
      });
    if (question === "malformed")
      return route.fulfill({
        json: { title: "Invalid", rows: [null], metric: { label: "Yards" } },
      });
    return route.fulfill({
      json: {
        title: "TEST passing yards leaders",
        season: 2023,
        metric: { key: "passingYards", label: "Passing yards" },
        explanation: "Synthetic imported regular-season records only.",
        rows:
          question === "empty"
            ? []
            : [
                {
                  playerId: "00-0000001",
                  name: "TEST Leader",
                  team: "TEST",
                  position: "QB",
                  value: 300,
                  rank: 1,
                },
                {
                  playerId: "00-0000002",
                  name: "TEST Zero",
                  team: "TEST",
                  position: "QB",
                  value: 0,
                  rank: 2,
                },
              ],
        sources: [
          {
            name: "TEST source",
            url: "https://example.com/football",
            retrievedAt: "2026-10-01T00:00:00Z",
            rows: 2,
            license: "Test-only fixture",
          },
        ],
      },
    });
  });
  await page.goto("/ui-fixture/search");
  const question = page.getByLabel("Your football question", { exact: true });
  const ask = page.getByRole("button", { name: "Ask", exact: true });
  await question.fill("passing yards leaders in 2023");
  await ask.click();
  await expect(
    page.getByRole("heading", { name: "TEST passing yards leaders" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "TEST Leader", exact: true }),
  ).toHaveAttribute("href", "/players/00-0000001?season=2023");
  await page
    .locator("#football-answer [data-chart-viewport]")
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole("group", { name: "Passing yards by player bar chart" }),
  ).toBeVisible();
  await expect(page.locator("#football-answer .recharts-surface")).toHaveCount(
    1,
  );
  await expect(page.locator("#football-answer tbody tr").last()).toContainText(
    "0",
  );
  await expect(page.getByRole("link", { name: "TEST source" })).toHaveCount(0);
  expect(questions[0].searchParams.get("season")).toBe("2026");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await question.fill("unsupported");
  await ask.click();
  await expect(
    page.getByText("Try passing yards leaders in 2023.", { exact: true }),
  ).toBeVisible();
  await expect(question).toHaveAttribute("aria-invalid", "true");
  for (const value of ["unavailable", "malformed"]) {
    await question.fill(value);
    await ask.click();
    await expect(
      page.getByText("Answer unavailable", { exact: true }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText(
      "PRIVATE INTERNAL DETAIL",
    );
  }
  await question.fill("empty");
  await ask.click();
  await expect(
    page.getByText("No matching statistics", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("#football-answer table")).toHaveCount(0);
  await page
    .getByRole("button", {
      name: "Who had the most passing yards in 2024?",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("link", { name: "TEST Leader", exact: true }),
  ).toBeVisible();
  expect(questions.at(-1)?.searchParams.get("question")).toBe(
    "Who had the most passing yards in 2024?",
  );
});

test("brand assets, both system themes, keyboard skip link and mobile shell", async ({
  page,
  request,
}) => {
  let lightBackground = "";
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByTestId("nfl-data-error")).toBeVisible();
    const shown = page.locator(".brand-mark img");
    await expect(shown).toBeVisible();
    await expect
      .poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    const background = await page
      .locator("body")
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    if (colorScheme === "light") lightBackground = background;
    else expect(background).not.toBe(lightBackground);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.keyboard.press("Tab");
    await expect(
      page.getByRole("link", { name: "Skip to content" }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main-content$/);
  }
  const appleIcon = await page
    .locator('link[rel="apple-touch-icon"]')
    .getAttribute("href");
  expect(appleIcon).toBeTruthy();
  for (const path of ["/icon.svg", appleIcon!, "/brand/ambiance-mark.svg"]) {
    const response = await request.get(path);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toMatch(/image\//);
    expect((await response.body()).length).toBeGreaterThan(100);
  }
});

for (const path of [
  "/",
  "/teams",
  "/games",
  "/players/99001",
  "/teams/991",
  "/games/99013",
]) {
  test(`production static shell is instant: ${path}`, async ({
    page,
    baseURL,
  }) => {
    await instant(
      page,
      async () => {
        await page.goto(path);
        await expect(page.getByTestId("nfl-loading")).toBeVisible();
        await expect(
          page.getByRole("link", { name: "Ambiance home" }),
        ).toBeVisible();
        await expect(page.getByTestId("nfl-data-error")).toHaveCount(0);
      },
      { baseURL },
    );
    await expect(page.getByTestId("nfl-data-error")).toBeVisible();
  });
}

for (const [name, path, from] of [
  ["Teams", "/teams", "/"],
  ["Games", "/games", "/teams"],
  ["Players", "/", "/games"],
]) {
  test(`production client navigation commits a prefetched skeleton: ${name}`, async ({
    page,
  }) => {
    await page.goto(from);
    await expect(page.getByTestId("nfl-data-error")).toBeVisible();
    await instant(page, async () => {
      await page
        .getByRole("navigation", { name: "Main navigation" })
        .getByRole("link", { name, exact: true })
        .click();
      await page.waitForURL((url) => url.pathname === path);
      await expect(page.getByTestId("nfl-loading")).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Ambiance home" }),
      ).toBeVisible();
      // Next retains the previous route inside a hidden Activity tree.
      await expect(
        page.locator('[data-testid="nfl-data-error"]:visible'),
      ).toHaveCount(0);
    });
    await expect(
      page.locator('[data-testid="nfl-data-error"]:visible'),
    ).toHaveCount(1);
  });
}

test("six real Recharts surfaces render; recent, season, career data keep zeros and gaps", async ({
  page,
}) => {
  await page.goto(profiles);
  await expect(page.getByRole("note")).toHaveText(fixtureLabel);
  await revealCharts(page);
  await expect(page.locator("svg.recharts-surface")).toHaveCount(6);
  await expect(
    page.locator('[role="group"][aria-label$="line chart"]'),
  ).toHaveCount(5);
  await expect(
    page.locator('[role="group"][aria-label$="team comparison"]'),
  ).toHaveCount(1);
  for (const [title, cells] of [
    [
      "Recent games",
      [
        "REG W3",
        "—",
        "REG W4",
        "300",
        "REG W5",
        "40",
        "REG W6",
        "-5",
        "POST W7",
        "90",
      ],
    ],
    [
      "Season game log",
      [
        "PRE W1",
        "100",
        "REG W2",
        "0",
        "REG W3",
        "—",
        "REG W4",
        "300",
        "REG W5",
        "40",
        "REG W6",
        "-5",
        "POST W7",
        "90",
      ],
    ],
    ["Career, season by season", ["2024", "—", "2025", "0", "2026", "335"]],
  ] as const) {
    const panel = card(page, title);
    await panel.getByText("View chart data", { exact: true }).click();
    await expect(panel.locator("tbody td")).toHaveText([...cells]);
  }
  // Verify the SVG itself breaks at the missing observation, not just the table.
  const curve = await card(page, "Season game log")
    .locator(".recharts-line-curve")
    .getAttribute("d");
  expect(curve?.match(/M/g)).toHaveLength(2);
  await expect(
    card(page, "Season game log").locator(".recharts-line-dot"),
  ).toHaveCount(6);
  const recent = card(page, "Recent games");
  await recent
    .getByLabel("Metric", { exact: true })
    .selectOption("passing:tds");
  await expect(
    recent.getByRole("group", { name: "Touchdowns · passing line chart" }),
  ).toBeVisible();
  await expect(recent.locator("tbody td")).toHaveText([
    "REG W3",
    "—",
    "REG W4",
    "0",
    "REG W5",
    "0",
    "REG W6",
    "0",
    "POST W7",
    "0",
  ]);
  const career = card(page, "Career totals");
  await expect(career).toContainText("335");
  await expect(career).toContainText(
    "Regular-season totals across available seasons",
  );
});

test("team roster, schedule, completed REG scores and history are consistent", async ({
  page,
}) => {
  await page.goto(profiles);
  const team = page.getByRole("region", { name: "Test team profile" });
  await expect(
    team.getByRole("heading", { name: "TEST Home Club", exact: true }),
  ).toBeVisible();
  await expect(
    card(page, "Roster").getByRole("link", { name: "TEST Quarterback" }),
  ).toHaveAttribute("href", "/players/99001?season=2026");
  await expect(team.locator('a[href^="/games/"]').first()).toHaveAttribute(
    "href",
    /\/games\/9901\d/,
  );
  await expect(team).not.toContainText(/Team 99[12]/);
  await expect(
    card(page, "Schedule & results").getByRole("link", {
      name: "TEST Away Club @ TEST Home Club",
    }),
  ).toHaveCount(7);
  const tradedRow = card(page, "Roster")
    .getByRole("row")
    .filter({ hasText: "TEST Traded Player" });
  await expect(
    tradedRow.getByRole("link", { name: "TSTA", exact: true }),
  ).toHaveAttribute("href", "/teams/992?season=2026");
  const appearances = card(page, "Recent appearances");
  await expect(appearances).not.toContainText(/Team 99[12]/);
  await expect(
    appearances.getByRole("link", { name: "TEST Away Club @ TEST Home Club" }),
  ).toHaveCount(5);
  const scores = card(page, "Game by game");
  await scores.getByText("View chart data", { exact: true }).click();
  await expect(scores.locator("tbody td")).toHaveText([
    "W2",
    "0",
    "W3",
    "—",
    "W4",
    "24",
    "W5",
    "30",
  ]);
  await scores.getByLabel("Metric", { exact: true }).selectOption("allowed");
  await expect(scores.locator("tbody td")).toHaveText([
    "W2",
    "7",
    "W3",
    "14",
    "W4",
    "14",
    "W5",
    "3",
  ]);
  const history = card(page, "Season history");
  await history.getByText("View chart data", { exact: true }).click();
  await expect(history.locator("tbody td")).toHaveText([
    "2024",
    "—",
    "2025",
    "0",
    "2026",
    "335",
  ]);
  await expect(
    team.getByRole("heading", { name: "Previous games", exact: true }),
  ).toBeVisible();
});

test("game comparison switches metrics, preserves missing versus zero, exposes box scores", async ({
  page,
}) => {
  await page.goto(profiles);
  const game = page.getByRole("region", { name: "Test game profile" });
  await expect(game.getByRole("heading", { level: 1 })).toHaveText(
    "TEST Away Club at TEST Home Club",
  );
  await expect(game.getByText("Final", { exact: true })).toBeVisible();
  const comparison = card(page, "Head to head");
  await comparison.scrollIntoViewIfNeeded();
  await expect(comparison.locator("dd")).toHaveText(["200", "300"]);
  await expect(comparison.locator(".recharts-bar-rectangle")).toHaveCount(2);
  await comparison
    .getByLabel("Metric", { exact: true })
    .selectOption("passing:tds");
  await expect(comparison.locator("dd")).toHaveText(["—", "0"]);
  await expect(
    comparison.getByRole("group", { name: "Touchdowns team comparison" }),
  ).toBeVisible();
  const boxScore = game.getByRole("region", {
    name: "Player box score",
    exact: true,
  });
  const awayStats = boxScore.getByRole("region", {
    name: "TEST Away Club player statistics",
  });
  const homeStats = boxScore.getByRole("region", {
    name: "TEST Home Club player statistics",
  });
  await expect(boxScore.getByRole("heading", { level: 3 })).toHaveText([
    "TEST Away Club",
    "TEST Home Club",
    "Unassigned players",
  ]);
  await expect(awayStats.locator("summary")).toContainText(
    "TEST Away Receiver",
  );
  await expect(awayStats.locator("summary")).not.toContainText(
    "TEST Quarterback",
  );
  await expect(homeStats.getByRole("heading", { level: 4 })).toHaveText([
    "Offense",
    "Defense",
    "Special teams",
    "Other positions",
  ]);
  for (const [unit, name] of [
    ["Offense", "TEST Quarterback"],
    ["Defense", "TEST Defender"],
    ["Special teams", "TEST Kicker"],
    ["Other positions", "TEST Unknown Position"],
  ]) {
    await expect(
      homeStats
        .getByRole("region", { name: unit, exact: true })
        .locator("summary"),
    ).toContainText(name);
  }
  await expect(
    homeStats.locator("summary").filter({ hasText: "TEST Away Receiver" }),
  ).toHaveCount(0);
  await expect(
    boxScore
      .getByRole("region", { name: "Unassigned players player statistics" })
      .locator("summary"),
  ).toContainText("TEST Unknown Team");
  await homeStats.scrollIntoViewIfNeeded();
  const headshot = homeStats.locator('img[alt="TEST Quarterback"]');
  await expect(headshot).toBeVisible();
  await expect
    .poll(() =>
      headshot.evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(
    awayStats.locator(
      '[data-slot="avatar-fallback"][aria-label="TEST Away Receiver"]',
    ),
  ).toBeVisible();
  const teamBoxes = game.getByRole("region", { name: "Team box scores" });
  await expect(teamBoxes.getByRole("heading")).toHaveText([
    "TEST Away Club",
    "TEST Home Club",
  ]);
  await expect(teamBoxes.locator("dd")).toHaveText(["200", "—", "300", "0"]);
  await game.locator("summary").filter({ hasText: "TEST Quarterback" }).click();
  await expect(
    game.getByRole("link", { name: "View player profile" }),
  ).toHaveAttribute("href", "/players/99001?season=2026");
  await expect(
    game
      .locator("#scoring-plays")
      .getByText("TEST touchdown — synthetic scoring event", { exact: true }),
  ).toBeVisible();
  await game
    .locator("#play-by-play summary")
    .filter({ hasText: "Quarter 2" })
    .click();
  await expect(
    game.getByText("TEST non-scoring play", { exact: true }),
  ).toBeVisible();
});

test("box scores retain both teams when statistics are unavailable", async ({
  page,
}) => {
  await page.goto("/ui-fixture/empty-box-score");
  const boxScore = page.getByRole("region", {
    name: "Player box score",
    exact: true,
  });
  await expect(boxScore.getByRole("heading", { level: 3 })).toHaveText([
    "TEST Away Club",
    "TEST Home Club",
  ]);
  await expect(
    boxScore.getByText("Player box score unavailable", { exact: true }),
  ).toHaveCount(2);
  await expect(
    page
      .getByRole("region", { name: "Team box scores" })
      .getByText("Metrics unavailable", { exact: true }),
  ).toHaveCount(2);
});

test("player box scores fit expanded statistics and avatars on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(profiles);
  const boxScore = page.getByRole("region", {
    name: "Player box score",
    exact: true,
  });
  await expect(boxScore.locator("summary")).toHaveCount(6);
  for (const summary of await boxScore.locator("summary").all()) {
    await summary.click();
    const bounds = await summary.boundingBox();
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
  }
  await expect(
    boxScore.getByRole("link", { name: "View player profile" }),
  ).toHaveCount(6);
  await expect(
    boxScore.getByRole("heading", { name: "Game statistics", exact: true }),
  ).toHaveCount(6);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("fixture profiles remain usable at mobile widths in both themes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.goto(profiles);
    await revealCharts(page);
    await expect(page.locator("svg.recharts-surface")).toHaveCount(6);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const ids = await page
      .locator("select")
      .evaluateAll((elements) => elements.map((el) => el.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const select of await page.locator("select").all())
      await expect(select).toHaveAccessibleName(/Metric|Season/);
    expect(
      await page
        .locator(".team-surface")
        .first()
        .evaluate((el) =>
          (el as HTMLElement).style.getPropertyValue("--team-color"),
        ),
    ).toBe("#004C54");
    await expect(
      page.locator('[data-slot="avatar-fallback"]').first(),
    ).toHaveText("TQ");
    await page.screenshot({
      path: test.info().outputPath(`profiles-mobile-${colorScheme}.png`),
      fullPage: true,
    });
  }
});

test("games default to recent weekly scores and toggle to the next schedule", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ui-fixture/games");
  const upcoming = page.getByRole("region", {
    name: "Upcoming games",
    exact: true,
  });
  const scores = page.getByRole("region", { name: "Scores", exact: true });
  const unresolved = page.getByRole("region", {
    name: "Results unavailable",
    exact: true,
  });
  const scoresToggle = page.getByRole("button", {
    name: "Scores",
    exact: true,
  });
  const scheduleToggle = page.getByRole("button", {
    name: "Schedule",
    exact: true,
  });
  await expect(scoresToggle).toHaveAttribute("aria-pressed", "true");
  await expect(
    scores.getByRole("link", { name: "Game details" }),
  ).toHaveAttribute("href", "/games/99016");
  await expect(upcoming).toHaveCount(0);
  await expect(page.getByLabel("Season type", { exact: true })).toHaveValue(
    "POST",
  );
  await expect(page.getByLabel("Week", { exact: true })).toHaveCount(0);

  await scheduleToggle.click();
  await expect(scheduleToggle).toHaveAttribute("aria-pressed", "true");
  await expect(
    upcoming.getByRole("link", { name: "Game preview" }),
  ).toHaveAttribute("href", "/games/99099");
  await expect(scores).toHaveCount(0);
  await expect(unresolved).toHaveCount(0);
  // Clicking the selected mode must not leave the view without a selection.
  await scheduleToggle.click();
  await expect(scheduleToggle).toHaveAttribute("aria-pressed", "true");

  await scoresToggle.click();
  await expect(scores.getByRole("link", { name: "Game details" })).toHaveCount(
    1,
  );
  await page.getByLabel("Season type", { exact: true }).selectOption("");
  await expect(scores.getByRole("link", { name: "Game details" })).toHaveCount(
    6,
  );
  await expect(
    unresolved.getByRole("link", { name: "Game details" }),
  ).toHaveAttribute("href", "/games/99015");
  await page.getByLabel("Week", { exact: true }).selectOption("2");
  await expect(
    scores.getByRole("link", { name: "Game details" }),
  ).toHaveAttribute("href", "/games/99011");
  await scheduleToggle.click();
  await expect(
    upcoming.getByRole("link", { name: "Game preview" }),
  ).toHaveAttribute("href", "/games/99099");
  await scoresToggle.click();
  await expect(page.getByLabel("Week", { exact: true })).toHaveValue("2");
  await expect(
    scores.getByRole("link", { name: "Game details" }),
  ).toHaveAttribute("href", "/games/99011");
  for (const control of await page
    .locator("main select, main button, header nav a")
    .all()) {
    if (await control.isVisible()) {
      const box = await control.boundingBox();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("attribution is centralized and transitions respect reduced motion", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(profiles);
  await expect(
    page.locator('main a[href*="nflverse"], main a[href*="creativecommons"]'),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Sources", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Data sources", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Data sources", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Browse source releases" }),
  ).toBeVisible();
  const css = await page.evaluate(() =>
    [...document.styleSheets]
      .flatMap((sheet) => {
        try {
          return [...sheet.cssRules].map((rule) => rule.cssText);
        } catch {
          return [];
        }
      })
      .join("\n"),
  );
  expect(css).toContain("prefers-reduced-motion");
  expect(css).toContain("view-transition");
});

test("season selection routes to the real profile without fabricating missing history", async ({
  page,
}) => {
  await page.goto(profiles);
  await page
    .getByRole("region", { name: "Test player profile" })
    .getByLabel("Season", { exact: true })
    .selectOption("2025");
  await expect(page).toHaveURL(/\/players\/99001\?season=2025$/);
  await expect(
    page.locator('[data-testid="nfl-data-error"]:visible'),
  ).toHaveCount(1);
  await expect(page.getByRole("note")).toHaveCount(0);
});

test("absent numeric observations render empty cards, never fabricated charts", async ({
  page,
}) => {
  await page.goto("/ui-fixture/empty");
  await expect(
    page.getByText("Trend not available", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Team comparison unavailable", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("svg.recharts-surface")).toHaveCount(0);
  await expect(page.getByLabel("Metric", { exact: true })).toHaveCount(0);
});

test("client GET search handles pagination, filters, unavailable, retry and empty responses", async ({
  page,
}) => {
  const calls: URL[] = [];
  let fail = false;
  await page.route("**/api/nfl/players?*", async (route) => {
    const url = new URL(route.request().url());
    calls.push(url);
    expect(route.request().method()).toBe("GET");
    if (fail)
      return route.fulfill({
        status: 503,
        json: { message: "PRIVATE INTERNAL DETAIL MUST NOT LEAK" },
      });
    const offset = Number(url.searchParams.get("offset"));
    const empty = url.searchParams.get("query") === "no match";
    return route.fulfill({
      json: {
        players: empty
          ? []
          : [{ ...player, name: offset ? "TEST Page Two" : player.name }],
        total: empty ? 0 : 26,
        hasMore: !empty && offset === 0,
      },
    });
  });
  await page.goto("/ui-fixture/search");
  // Hydration reuses the server result; only a user change performs a GET.
  expect(calls).toHaveLength(0);
  await expect(
    page.getByRole("button", { name: "Previous", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("link", { name: "TEST Page Two" })).toBeVisible();
  expect(calls.at(-1)?.searchParams.get("offset")).toBe("25");
  await page.getByLabel("Position", { exact: true }).selectOption("QB");
  await expect(page.getByRole("link", { name: player.name })).toBeVisible();
  expect(calls.at(-1)?.searchParams.get("offset")).toBe("0");
  expect(calls.at(-1)?.searchParams.get("position")).toBe("QB");
  await page.getByLabel("Team", { exact: true }).selectOption("991");
  await expect.poll(() => calls.at(-1)?.searchParams.get("team")).toBe("991");
  await expect(
    page.getByRole("link", { name: "TSTH", exact: true }),
  ).toHaveAttribute("href", "/teams/991?season=2026");
  fail = true;
  await page.getByLabel("Search players", { exact: true }).fill("failure");
  await expect(
    page.getByText("Search is temporarily unavailable", { exact: true }),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText(
    "PRIVATE INTERNAL DETAIL",
  );
  fail = false;
  await page.getByRole("button", { name: "Retry search" }).click();
  await expect(page.getByRole("link", { name: player.name })).toBeVisible();
  await page.getByLabel("Search players", { exact: true }).fill("no match");
  await expect(
    page.getByText("No players found", { exact: true }),
  ).toBeVisible();
  for (const url of calls) {
    expect(url.searchParams.get("limit")).toBe("25");
    expect(url.searchParams.get("season")).toBe("2026");
  }
});

test("malformed search payloads fail closed rather than rendering invented results", async ({
  page,
}) => {
  await page.route("**/api/nfl/players?*", (route) =>
    route.fulfill({ json: { players: "invalid", total: 999, hasMore: true } }),
  );
  await page.goto("/ui-fixture/search");
  await page
    .getByLabel("Search players", { exact: true })
    .fill("malformed response");
  await expect(
    page.getByText("Search is temporarily unavailable", { exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: player.name })).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Next", exact: true }),
  ).toBeDisabled();
});

test("a stale search cannot replace the latest result", async ({ page }) => {
  let release!: () => void;
  let requested!: () => void;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    requested = resolve;
  });
  await page.route("**/api/nfl/players?*", async (route) => {
    const query = new URL(route.request().url()).searchParams.get("query");
    if (query === "slow") {
      requested();
      await slow;
    }
    await route
      .fulfill({
        json: {
          players: [
            {
              ...player,
              name: query === "slow" ? "STALE RESULT" : "CURRENT RESULT",
            },
          ],
          total: 1,
          hasMore: false,
        },
      })
      .catch(() => {}); // Expected if AbortController canceled the old request.
  });
  await page.goto("/ui-fixture/search");
  await page.getByLabel("Search players", { exact: true }).fill("slow");
  await started;
  await page.getByLabel("Search players", { exact: true }).fill("latest");
  await expect(
    page.getByRole("link", { name: "CURRENT RESULT" }),
  ).toBeVisible();
  release();
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("link", { name: "STALE RESULT" })).toHaveCount(0);
});
