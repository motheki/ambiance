import { readFile } from "node:fs/promises";
import { expect as baseExpect, test } from "@playwright/test";

const expect = baseExpect.configure({ timeout: 20_000 });

// API POST bodies contain private capabilities, including in read-only tests.
test.use({
  storageState: { cookies: [], origins: [] },
  trace: "off",
  video: "off",
  screenshot: "off",
});
test.setTimeout(60_000);

test.beforeEach(async ({ page, baseURL }) => {
  const frontend = new URL(baseURL!);
  expect(
    frontend.protocol === "http:" &&
      frontend.port === "3108" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(frontend.hostname),
  ).toBe(true);
  // This suite never opts into remote writes. Fail before an accidental mutation.
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const read =
      url.origin === frontend.origin &&
      url.search === "" &&
      ((url.pathname === "/api/board" && request.method() === "GET") ||
        (url.pathname === "/api/draft" && request.method() === "POST"));
    if (!read) {
      await route.abort();
      expect(
        false,
        "Blocked unexpected API request in read-only UI suite",
      ).toBe(true);
      return;
    }
    await route.continue();
  });
});

test("Base UI nova navigation identifies the current page and retains the instant route shell", async ({
  page,
}) => {
  const config = JSON.parse(
    await readFile(new URL("../../components.json", import.meta.url), "utf8"),
  );
  expect(config.style).toBe("base-nova");
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Main navigation" });
  for (const [label, marker, href] of [
    ["Draft room", "draft-content", "/"],
    ["Sources & audit", "source-content", "/sources"],
    ["Methodology", "methodology-content", "/methodology"],
    ["Draft room", "draft-content", "/"],
  ]) {
    const link = navigation.getByRole("link", { name: label, exact: true });
    // Base UI render composition must retain actual anchors, not role-only buttons.
    await expect(link).toHaveJSProperty("tagName", "A");
    await expect(link).toHaveAttribute("href", href);
    await expect(
      navigation.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(new URL(href, page.url()).href);
    await expect(page.getByTestId(marker)).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(navigation.locator('[aria-current="page"]')).toHaveCount(1);
  }
});

test("position filters support keyboard navigation and search has a recoverable empty state", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("draft-content")).toBeVisible();
  const group = page.getByRole("group", {
    name: "Filter by position",
    exact: true,
  });
  const names = page
    .getByRole("region", { name: "The big board", exact: true })
    .getByRole("button", { name: /^View .+ details$/ });
  const originalNames = await names.allTextContents();
  expect(originalNames.length).toBeGreaterThan(0);
  const all = group.getByRole("button", { name: "All positions", exact: true });
  await all.focus();
  await page.keyboard.press("ArrowRight");
  const qb = group.getByRole("button", { name: "QB", exact: true });
  await expect(qb).toBeFocused();
  await page.keyboard.press("Space");
  await expect(qb).toHaveAttribute("aria-pressed", "true");
  const board = page.getByRole("region", {
    name: "The big board",
    exact: true,
  });
  const positions = () =>
    board
      .locator("tbody tr td:nth-child(2) [data-slot=badge]")
      .filter({ hasText: /^(QB|RB|WR|TE|K|DST)$/ });
  const qbCount = await positions().count();
  expect(qbCount).toBeGreaterThan(0);
  await expect(positions()).toHaveText(Array(qbCount).fill("QB"));
  // Base UI supplies arrays, including [] when toggling the selected item off.
  // The app deliberately keeps one selection instead of losing the filter.
  await qb.click();
  await expect(qb).toHaveAttribute("aria-pressed", "true");
  await expect(positions()).toHaveText(Array(qbCount).fill("QB"));
  const rb = group.getByRole("button", { name: "RB", exact: true });
  await rb.click();
  await expect(rb).toHaveAttribute("aria-pressed", "true");
  await expect(qb).toHaveAttribute("aria-pressed", "false");
  await expect(group.locator('[aria-pressed="true"]')).toHaveCount(1);
  const rbCount = await positions().count();
  expect(rbCount).toBeGreaterThan(0);
  await expect(positions()).toHaveText(Array(rbCount).fill("RB"));
  await page.keyboard.press("/");
  const search = page.getByRole("searchbox", { name: "Search player or team" });
  await expect(search).toBeFocused();
  await search.fill("no-such-player-ui-regression");
  await expect(
    page.getByText("No players in this view.", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(search).toHaveValue("");
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(group.locator('[aria-pressed="true"]')).toHaveCount(1);
  await expect(names).toHaveText(originalNames);
  await expect(
    page
      .getByRole("region", { name: "The big board", exact: true })
      .locator("tbody tr")
      .first(),
  ).toBeVisible();
});

test("404 recovery is a real keyboard-operable link, not a Base UI button", async ({
  page,
}) => {
  await page.goto("/__ambiance_missing_page__");
  await expect(
    page.getByText("404 / OUT OF BOUNDS", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "This page isn’t on the board." }),
  ).toBeVisible();
  const back = page.getByRole("link", {
    name: "Back to draft room",
    exact: true,
  });
  await expect(back).toHaveJSProperty("tagName", "A");
  await expect(back).toHaveAttribute("href", "/");
  await expect(
    page.getByRole("button", { name: "Back to draft room", exact: true }),
  ).toHaveCount(0);
  await back.focus();
  await expect(back).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new URL("/", page.url()).href);
  await expect(page.getByTestId("draft-content")).toBeVisible();
});

test("compact mobile layouts contain tables and keep the slot control separate from actions", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  for (const [path, marker] of [
    ["/", "draft-content"],
    ["/sources", "source-content"],
    ["/methodology", "methodology-content"],
  ]) {
    await page.goto(path);
    await expect(page.getByTestId(marker)).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto("/");
  await expect(page.getByTestId("draft-content")).toBeVisible();
  const slot = await page
    .getByLabel("Your slot", { exact: true })
    .boundingBox();
  const undo = await page
    .getByRole("button", { name: "Undo pick", exact: true })
    .boundingBox();
  expect(slot).not.toBeNull();
  expect(undo).not.toBeNull();
  expect(slot!.width).toBeGreaterThan(70);
  expect(
    slot!.x + slot!.width <= undo!.x || slot!.y + slot!.height <= undo!.y,
  ).toBe(true);
});
