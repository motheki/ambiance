import { expect, test } from "@playwright/test";

for (const colorScheme of ["light", "dark"] as const) {
  test(`warm ${colorScheme} layout, keyboard filters and mobile fit`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/nfl/players");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Players");
    const position = page.getByRole("combobox", {
      name: "Position",
      exact: true,
    });
    await expect(position).toBeVisible({ timeout: 30000 });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    // The page is readable before its scripts run; a key pressed then does nothing.
    await expect(async () => {
      await position.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("option", { name: "QB", exact: true })).toBeVisible({
        timeout: 1000,
      });
    }).toPass();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(position).toBeFocused();
    await expect(position).toContainText("QB");
    await position.click();
    await page.keyboard.press("Escape");
    await expect(position).toBeFocused();
    await expect(page.locator(".league-link[aria-current]")).toHaveText("NFL");
    await expect(page.locator('.section-tab[aria-current="page"]')).toHaveText("Players");
    await expect(page.locator('[data-slot="table-head"]').first()).toBeVisible({
      timeout: 30000,
    });
    const colors = await page.evaluate(() => {
      const luminance = (rgb: number[]) =>
        rgb
          .map((v) => v / 255)
          .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
      const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const ratio = (a: string, b: string) => {
        const values = [luminance(parse(a)), luminance(parse(b))].sort((a, b) => b - a);
        return (values[0] + 0.05) / (values[1] + 0.05);
      };
      const body = getComputedStyle(document.body);
      const control = getComputedStyle(document.querySelector(".filter-select-trigger")!);
      const muted = getComputedStyle(document.querySelector('[data-slot="table-head"]')!);
      const primary = getComputedStyle(document.querySelector(".league-link[aria-current]")!);
      return {
        background: body.backgroundColor,
        text: ratio(body.color, body.backgroundColor),
        muted: ratio(muted.color, control.backgroundColor),
        edge: ratio(control.borderTopColor, control.backgroundColor),
        primary: ratio(primary.color, primary.backgroundColor),
      };
    });
    expect(colors.background).toBe(
      colorScheme === "light" ? "rgb(234, 223, 207)" : "rgb(33, 28, 23)",
    );
    expect(colors.text).toBeGreaterThanOrEqual(4.5);
    expect(colors.muted).toBeGreaterThanOrEqual(4.5);
    expect(colors.edge).toBeGreaterThanOrEqual(3);
    expect(colors.primary).toBeGreaterThanOrEqual(4.5);
    expect(
      await page.locator("[data-site-header]").evaluate((el) => el.getBoundingClientRect().height),
    ).toBeLessThanOrEqual(64);
    console.info(colorScheme, colors);
    await expect(page.locator("#player-results")).toHaveAttribute("aria-busy", "false", {
      timeout: 30000,
    });
    await page.screenshot({
      path: `.tmp/counter-culture-${colorScheme}-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(position).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    const positionBox = await position.boundingBox();
    expect(positionBox!.y).toBeLessThan(844);
    // Brand row plus the section tabs stay within ~100px on a phone.
    expect(
      await page.locator("[data-site-header]").evaluate((el) => el.getBoundingClientRect().height),
    ).toBeLessThanOrEqual(100);
    await position.click();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    const box = await list.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    await page.keyboard.press("Escape");
    await page.screenshot({
      path: `.tmp/counter-culture-${colorScheme}-mobile.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
}

test("profile intent prefetch includes content and profile sections work on mobile", async ({
  page,
}) => {
  await page.goto("/nfl/players");
  const player = page.locator('#player-results a[href^="/nfl/players/"]').first();
  await expect(player).toBeVisible({ timeout: 30000 });
  await page.getByRole("combobox", { name: "Position", exact: true }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  const href = (await player.getAttribute("href"))!;
  const prefetched = page.waitForResponse(async (response) => {
    const url = new URL(response.url());
    return (
      url.pathname === new URL(href, "http://localhost").pathname &&
      url.searchParams.has("_rsc") &&
      (await response.text()).includes("player-content")
    );
  });
  await player.focus();
  const response = await prefetched;
  expect(await response.text()).toContain("player-content");
  await player.click();
  await expect(page.getByTestId("player-content")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Career", exact: true }).click();
  await expect(page).toHaveURL(/#career$/);
  expect(
    await page.locator("#career").evaluate((el) => el.getBoundingClientRect().top),
  ).toBeGreaterThanOrEqual(100);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const team = page.locator('main header a[href^="/nfl/teams/"]').first();
  await team.click();
  await expect(page.getByTestId("team-content")).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole("link", { name: "Roster", exact: true }).click();
  await expect(page).toHaveURL(/#roster$/);
  const game = page.locator('#games a[href^="/nfl/games/"]').first();
  await game.click();
  await expect(page.getByRole("heading", { name: "Box score" })).toBeVisible({
    timeout: 30000,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("old NFL URLs redirect permanently and keep the query string", async ({ request }) => {
  for (const [from, to] of [
    ["/teams?season=2024", "/nfl/teams?season=2024"],
    ["/games", "/nfl/games"],
    ["/players/00-0033873?season=2023", "/nfl/players/00-0033873?season=2023"],
    ["/college/search?q=ala&season=2025", "/college/players?q=ala&season=2025"],
  ]) {
    const response = await request.get(from, { maxRedirects: 0 });
    expect(response.status()).toBe(308);
    expect(new URL(response.headers().location, "http://localhost").pathname).toBe(
      new URL(to, "http://localhost").pathname,
    );
  }
});

test("a route change never draws two pages at once", async ({ page }) => {
  await page.goto("/nfl/teams");
  const link = page.locator('main a[href^="/nfl/teams/"]').first();
  await expect(link).toBeVisible({ timeout: 30000 });
  await page.evaluate(() => {
    const w = window as unknown as { overlaps: number };
    w.overlaps = 0;
    const sample = () => {
      // Opacity of the outgoing and incoming page snapshots in this frame.
      let old = 0;
      let incoming = 0;
      for (const animation of document.getAnimations()) {
        const effect = animation.effect as KeyframeEffect | null;
        const pseudo = effect?.pseudoElement ?? "";
        const progress = Number(effect?.getComputedTiming().progress ?? 0);
        const name = (animation as CSSAnimation).animationName;
        if (pseudo.includes("view-transition-old(") && name === "vt-fade-out")
          old = Math.max(old, 1 - progress);
        // Route changes delay the incoming page; data reveals cross-fade a text-free skeleton.
        const delayed = Number(effect?.getTiming().delay ?? 0) > 0;
        const page = !pseudo.includes("site-footer");
        if (pseudo.includes("view-transition-new(") && name === "vt-fade-in" && delayed && page)
          incoming = Math.max(incoming, progress);
      }
      if (old > 0.02 && incoming > 0.02) w.overlaps++;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await link.click();
  await expect(page.getByTestId("team-content")).toBeVisible({
    timeout: 30000,
  });
  expect(await page.evaluate(() => (window as unknown as { overlaps: number }).overlaps)).toBe(0);
});

test("college has its own six sections, keeps the season and fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/college?season=2025");
  await expect(page.getByTestId("cfb-content")).toBeVisible({ timeout: 30000 });
  await expect(page.locator(".league-link[aria-current]")).toHaveText("College");
  const tabs = page.locator('[data-league-tabs="college"] .section-tab');
  await expect(tabs).toHaveText(["Overview", "Players", "Teams", "Games", "Leaders", "Recruiting"]);
  await expect(tabs.nth(2)).toHaveAttribute("href", "/college/teams?season=2025");
  // The poll keeps rank, team, record and points without clipping or scrolling.
  const poll = page.getByRole("table", { name: /AP Top 25/ });
  await expect(poll).toBeVisible();
  expect(
    await poll.evaluate((table) => {
      const box = table.parentElement!;
      return box.scrollWidth - box.clientWidth;
    }),
  ).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await tabs.nth(3).click();
  await expect(page.getByTestId("cfb-games-content")).toBeVisible({
    timeout: 30000,
  });
  await expect(page).toHaveURL(/\/college\/games\?season=2025/);
  const game = page.locator('main a[href^="/college/games/"]').first();
  await game.click();
  await expect(page.getByTestId("cfb-game-content")).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Games");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("college profiles have a breadcrumb and a sticky section bar", async ({ page }) => {
  await page.goto("/college/teams");
  const team = page.locator('main a[href^="/college/teams/"]').first();
  await expect(team).toBeVisible({ timeout: 30000 });
  await team.click();
  await expect(page.getByTestId("cfb-team-content")).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Teams");
  await page.getByRole("link", { name: "Roster", exact: true }).click();
  await expect(page).toHaveURL(/#roster$/);
  const player = page.locator('#roster a[href^="/college/players/"]').first();
  await player.click();
  await expect(page.getByTestId("cfb-player-content")).toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByRole("region", { name: "Game log" })).toBeVisible({
    timeout: 30000,
  });
});

test("a client that names itself as a script is refused, and can still read robots.txt", async ({
  playwright,
  baseURL,
}) => {
  const script = await playwright.request.newContext({ baseURL, userAgent: "curl/8.7.1" });
  expect((await script.get("/nfl/players")).status()).toBe(403);
  expect((await script.get("/api/nfl")).status()).toBe(403);
  const robots = await script.get("/robots.txt");
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain("Disallow: /");
  await script.dispose();
});
