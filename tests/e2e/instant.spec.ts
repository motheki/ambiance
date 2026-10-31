import { test, expect as baseExpect, type Page } from "@playwright/test";
import { instant } from "@next/playwright";

const expect = baseExpect.configure({ timeout: 20_000 });
test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: "block",
  trace: "off",
  video: "off",
  screenshot: "off",
});
test.describe.configure({ retries: 0 });
test.setTimeout(60_000);
const blocked = new WeakMap<Page, number>();

test.beforeEach(async ({ page, context, baseURL }) => {
  const frontend = new URL(baseURL!);
  expect(frontend.protocol).toBe("http:");
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(frontend.hostname);
  blocked.set(page, 0);
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const read =
      ["GET", "HEAD"].includes(request.method()) &&
      (url.origin === frontend.origin
        ? !url.pathname.startsWith("/api/") || url.pathname === "/api/nfl"
        : request.method() === "GET" && request.resourceType() === "image");
    if (!read) {
      blocked.set(page, blocked.get(page)! + 1);
      await route.abort();
      return;
    }
    // Do not continue() past another handler: retain @next/playwright's actual
    // prefetch/dynamic-content blocking rig, not a mocked network delay.
    await route.fallback();
  });
});

test.afterEach(async ({ page }) => {
  expect(
    blocked.get(page),
    "No writes, retired APIs, cron or external API calls",
  ).toBe(0);
  if (page.url() !== "about:blank") {
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).some((key) =>
          /draft|capability|credential|token/i.test(key),
        ),
      ),
    ).toBe(false);
    await expect(
      page.getByRole("button", { name: /draft|log\s?in|sign\s?in|sign\s?up/i }),
    ).toHaveCount(0);
  }
});

test("initial NFL shell contains its actual fallback heading before public data streams", async ({
  page,
  baseURL,
}) => {
  await instant(
    page,
    async () => {
      await page.goto("/");
      const shell = page.getByTestId("nfl-shell");
      await expect(shell).toBeVisible();
      await expect(
        shell.getByRole("heading", { name: "NFL explorer", exact: true }),
      ).toBeVisible();
      await expect(shell.getByTestId("nfl-loading")).toBeVisible();
      await expect(shell.getByRole("status")).toHaveText(
        "Loading the published NFL snapshot…",
      );
      await expect(page.getByTestId("nfl-content")).toHaveCount(0);
    },
    { baseURL },
  );
  await expect(page.getByTestId("nfl-content")).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Every number has a story.",
      exact: true,
    }),
  ).toBeVisible();
});

for (const [path, label, shellId, contentId, heading] of [
  ["/", "Players", "nfl-shell", "nfl-content", "NFL explorer"],
  ["/teams", "Teams", "teams-shell", "teams-content", "NFL teams"],
  ["/games", "Games", "games-shell", "games-content", "NFL games"],
  [
    "/sources",
    "Sources",
    "sources-shell",
    "sources-content",
    "Know your sources.",
  ],
  [
    "/methodology",
    "Methodology",
    "methodology-shell",
    "methodology-content",
    "How the numbers work.",
  ],
] as const) {
  test(`${label} navigation commits its prefetched shell while dynamic NFL data is blocked`, async ({
    page,
  }) => {
    // Never visit the destination first: a previously retained full page would
    // turn this into a cache/history test rather than a prefetch-shell test.
    const from = path === "/sources" ? "/methodology" : "/sources";
    await page.goto(from);
    await expect(
      page.getByTestId(
        from === "/sources" ? "sources-content" : "methodology-content",
      ),
    ).toBeVisible();
    const navigation = page.getByRole("navigation", {
      name: "Main navigation",
      exact: true,
    });
    await instant(page, async () => {
      await navigation.getByRole("link", { name: label, exact: true }).click();
      await page.waitForURL(
        (url) => url.pathname === path && url.search === "",
      );
      const shell = page.getByTestId(shellId);
      await expect(shell).toBeVisible();
      await expect(
        shell.getByRole("heading", { name: heading, exact: true }),
      ).toBeVisible();
      await expect(shell.getByTestId("nfl-loading")).toBeVisible();
      await expect(shell.getByRole("status")).toHaveText(
        "Loading the published NFL snapshot…",
      );
      await expect(shell.locator('[data-slot="skeleton"]')).toHaveCount(3);
      await expect(page.getByTestId(contentId)).toHaveCount(0);
      await expect(
        navigation.getByRole("link", { name: label, exact: true }),
      ).toHaveAttribute("aria-current", "page");
    });
    await expect(page.getByTestId(contentId)).toBeVisible();
    await expect(
      page.getByTestId(shellId).getByTestId("nfl-loading"),
    ).toHaveCount(0);
  });
}
