import { test, expect as baseExpect } from "@playwright/test";
import { instant } from "@next/playwright";

const expect = baseExpect.configure({ timeout: 20_000 });
// Keep capabilities out of inherited traces and start every context empty.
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
        "Blocked unexpected API request in read-only instant suite",
      ).toBe(true);
      return;
    }
    await route.continue();
  });
});

test("draft heading is present before live data on initial load", async ({
  page,
  baseURL,
}, testInfo) => {
  await instant(
    page,
    async () => {
      await page.goto("/");
      await expect(page.getByTestId("draft-shell")).toBeVisible();
      await expect(
        page.getByRole("status", { name: "Loading draft data" }),
      ).toBeVisible();
      await expect(page.getByTestId("draft-content")).toHaveCount(0);
      await page.screenshot({ path: testInfo.outputPath("draft-shell.png") });
    },
    { baseURL },
  );
  await expect(page.getByTestId("draft-content")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("draft-loaded.png") });
});

test("source navigation shows its shell before live audit data", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("draft-content")).toBeVisible();
  await instant(page, async () => {
    await page
      .getByRole("link", { name: "Sources & audit", exact: true })
      .click();
    await expect(page.getByTestId("source-shell")).toBeVisible();
    await expect(
      page.getByRole("status", { name: "Loading draft data" }),
    ).toBeVisible();
    await expect(page.getByTestId("source-content")).toHaveCount(0);
  });
  await expect(page.getByTestId("source-content")).toBeVisible();
});

test("draft navigation shows the heading before live data", async ({
  page,
}) => {
  await page.goto("/sources");
  await expect(page.getByTestId("source-content")).toBeVisible();
  await instant(page, async () => {
    await page.getByRole("link", { name: "Draft room", exact: true }).click();
    await expect(page.getByTestId("draft-shell")).toBeVisible();
    await expect(
      page.getByRole("status", { name: "Loading draft data" }),
    ).toBeVisible();
    await expect(page.getByTestId("draft-content")).toHaveCount(0);
  });
  await expect(page.getByTestId("draft-content")).toBeVisible();
});

test("methodology navigation keeps the research heading instant", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByTestId("draft-content")).toBeVisible();
  await instant(page, async () => {
    await page.getByRole("link", { name: "Methodology", exact: true }).click();
    await expect(page.getByTestId("methodology-shell")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Start with the right league." }),
    ).toBeVisible();
    await expect(
      page.getByRole("main").locator('[data-slot="skeleton"]'),
    ).toBeVisible();
    await expect(page.getByTestId("methodology-content")).toHaveCount(0);
  });
  await expect(page.getByTestId("methodology-content")).toBeVisible();
});
