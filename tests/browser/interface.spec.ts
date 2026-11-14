import { expect, test } from "@playwright/test";

for (const colorScheme of ["light", "dark"] as const) {
  test(`warm ${colorScheme} layout, keyboard filters and mobile fit`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Football, at a glance");
    const position = page.getByRole("combobox", {
      name: "Position",
      exact: true,
    });
    await expect(position).toBeVisible({ timeout: 30000 });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await position.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("option", { name: "QB", exact: true })).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(position).toBeFocused();
    await expect(position).toContainText("QB");
    await position.click();
    await page.keyboard.press("Escape");
    await expect(position).toBeFocused();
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
      const muted = getComputedStyle(document.querySelector('[data-slot="card-description"]')!);
      const primary = getComputedStyle(document.querySelector('nav a[aria-current="page"]')!);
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
    const questionBackground = await page
      .locator("#football-question")
      .evaluate((input) => getComputedStyle(input.parentElement!).backgroundColor);
    if (colorScheme === "dark") expect(questionBackground).toBe("rgb(44, 37, 30)");
    console.info(colorScheme, colors);
    await expect(page.locator("#player-results")).toHaveAttribute("aria-busy", "false", {
      timeout: 30000,
    });
    await page.screenshot({
      path: `.tmp/ambiance-${colorScheme}-desktop.png`,
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(position).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    const searchBox = await page.getByRole("searchbox", { name: "Search players" }).boundingBox();
    expect(searchBox!.y).toBeLessThan(844);
    const questionBox = await page
      .getByRole("region", { name: "Ask a football question" })
      .boundingBox();
    expect(searchBox!.y).toBeLessThan(questionBox!.y);
    await position.click();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    const box = await list.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    await page.keyboard.press("Escape");
    await page.screenshot({
      path: `.tmp/ambiance-${colorScheme}-mobile.png`,
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
}

test("profile intent prefetch includes content and profile sections work on mobile", async ({
  page,
}) => {
  await page.goto("/");
  const player = page.locator('#player-results a[href^="/players/"]').first();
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
  const team = page.locator('#overview a[href^="/teams/"]').first();
  await team.click();
  await expect(page.getByTestId("team-content")).toBeVisible({
    timeout: 30000,
  });
  await page.getByRole("link", { name: "Roster", exact: true }).click();
  await expect(page).toHaveURL(/#roster$/);
  const game = page.locator('#games a[href^="/games/"]').first();
  await game.click();
  await expect(page.getByRole("heading", { name: "Player box score" })).toBeVisible({
    timeout: 30000,
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
