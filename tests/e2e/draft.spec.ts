import { readFile } from "node:fs/promises";
import {
  expect,
  test,
  type Download,
  type Page,
  type Request,
  type Route,
} from "@playwright/test";

const CAPABILITY_KEY = "ambiance:draft-capability:v1";
const initialPlayerCounts = new WeakMap<Page, number>();
const capabilityFingerprints = new Set<string>();

function initialPlayerCount(page: Page) {
  const count = initialPlayerCounts.get(page);
  if (count === undefined)
    throw new Error("Initial board count was not captured.");
  return count;
}

// Opt in only to my_db. The server must independently target my_db.ambiance;
// a same-origin browser request cannot attest to the server's database config.
// These tests leave records under fresh random capabilities, never real user keys.
test.skip(
  process.env.AMBIANCE_E2E_DATABASE !== "my_db",
  "Remote mutations require explicit AMBIANCE_E2E_DATABASE=my_db opt-in.",
);
// Even an inherited failure trace would capture capability-bearing JSON bodies.
// Do not run these specs with network/debug logging or HAR recording enabled.
test.use({
  storageState: { cookies: [], origins: [] },
  trace: "off",
  video: "off",
  screenshot: "off",
});
test.setTimeout(120_000);
const apiExpect = expect.configure({ timeout: 20_000 });

function apiRequest(
  request: Request,
  page: Page,
  path: string,
  method: string,
) {
  const url = new URL(request.url());
  return (
    url.origin === new URL(page.url()).origin &&
    url.pathname === path &&
    url.search === "" &&
    request.method() === method
  );
}

// Only return booleans to assertions: never attach requests, bodies or headers.
function privateRequest(request: Request) {
  try {
    const body = request.postDataJSON();
    return (
      /^[a-f0-9]{64}$/.test(body.secret) &&
      !request.url().includes(body.secret) &&
      !JSON.stringify(request.headers()).includes(body.secret) &&
      !request.headers().authorization &&
      request.headers()["content-type"] === "application/json" &&
      Object.keys(body).sort().join(",") ===
        (request.method() === "POST"
          ? "secret"
          : "expectedRevision,secret,state")
    );
  } catch {
    return false;
  }
}

async function capabilityFingerprint(page: Page) {
  // The bearer key never leaves the browser, including in evaluate arguments.
  return page.evaluate(async (key) => {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(localStorage.getItem(key) ?? ""),
    );
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }, CAPABILITY_KEY);
}

const board = (page: Page) =>
  page.getByRole("region", { name: "The big board", exact: true });
const rows = (page: Page) => board(page).locator("tbody tr");
const playerRow = (page: Page, name: string) =>
  rows(page).filter({
    has: page.getByRole("button", {
      name: `View ${name} details`,
      exact: true,
    }),
  });
const stat = (page: Page, label: string) =>
  page
    .locator("section")
    .filter({
      has: page.getByText(label, { exact: true }),
    })
    .locator(":scope > p")
    .nth(1);
const syncText = (revision: number) =>
  `Private draft · revision ${revision} · checks every 4 seconds and on focus`;
const sync = (page: Page) =>
  page.getByText(
    /^Private draft · revision \d+ · checks every 4 seconds and on focus$/,
  );

async function revision(page: Page) {
  await expect(sync(page)).toBeVisible();
  return Number((await sync(page).innerText()).match(/revision (\d+)/)![1]);
}

async function saved(page: Page, action: () => Promise<unknown>) {
  const previous = await revision(page);
  const saving = page.waitForResponse((response) =>
    apiRequest(response.request(), page, "/api/draft", "PUT"),
  );
  await action();
  const response = await saving;
  expect(privateRequest(response.request())).toBe(true);
  expect(response.request().postDataJSON().expectedRevision === previous).toBe(
    true,
  );
  expect(response.status()).toBe(200);
  expect(response.headers()["cache-control"]).toContain("no-store");
  // Inspect only the revision; never attach a raw API payload to a failure.
  expect((await response.json()).revision === previous + 1).toBe(true);
  await apiExpect(sync(page)).toHaveText(syncText(previous + 1));
  await expect(
    page.getByRole("status").filter({ hasText: "Draft saved securely." }),
  ).toBeVisible();
  return previous + 1;
}

async function reloadSaved(page: Page, expectedRevision: number) {
  await page.reload();
  await apiExpect(sync(page)).toHaveText(syncText(expectedRevision));
}

async function pickFirst(page: Page, owner: "mine" | "taken") {
  const row = rows(page).first();
  const name = await row
    .getByRole("button", { name: /^View .+ details$/ })
    .innerText();
  const newRevision = await saved(page, () =>
    row
      .getByRole("button", {
        name:
          owner === "mine" ? `Draft ${name} to my team` : `Mark ${name} taken`,
        exact: true,
      })
      .click(),
  );
  await expect(playerRow(page, name)).toHaveCount(0);
  return { name, revision: newRevision };
}

async function downloadJson(download: Download) {
  expect(download.suggestedFilename()).toMatch(
    /^ambiance-draft-\d{4}-backup\.json$/,
  );
  expect(await download.failure()).toBeNull();
  const path = await download.path();
  expect(path).not.toBeNull();
  const contents = await readFile(path!, "utf8");
  let value;
  try {
    value = JSON.parse(contents);
  } catch {
    // JSON parser errors can quote input; never echo a malformed private export.
    throw new Error("Downloaded backup is not valid JSON.");
  }
  // Fail before later state diffs if an export accidentally includes a key/token.
  expect(
    value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      Object.keys(value).sort().join(",") ===
        "boardId,league,picks,season,seat,version",
  ).toBe(true);
  return value;
}

async function backup(page: Page) {
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save backup", exact: true }).click();
  return downloadJson(await downloading);
}

async function upload(page: Page, contents: string) {
  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await (
    await choosing
  ).setFiles({
    name: "draft-backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(contents),
  });
}

async function expectNoPageOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
}

test.beforeEach(async ({ page, baseURL }) => {
  // Fail closed before navigation to anything except the parent's local server.
  expect(baseURL, "These mutation tests must only run locally").toBeTruthy();
  const frontend = new URL(baseURL!);
  expect(["localhost", "127.0.0.1", "[::1]"]).toContain(frontend.hostname);
  expect(frontend.protocol).toBe("http:");
  expect(frontend.port).toBe("3108");
  // A visible conflicting server override is unsafe, even with the opt-in flag.
  // An unset runner value is allowed because Next.js may load it from .env.local.
  expect(
    process.env.AMBIANCE_MOTHERDUCK_DATABASE === undefined ||
      process.env.AMBIANCE_MOTHERDUCK_DATABASE === "my_db",
  ).toBe(true);

  // Fail closed before any mutation until the compiled client's real API reads
  // confirm a new empty draft. No mocked API or direct MotherDuck browser calls.
  let maySave = false;
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (!["fetch", "xhr"].includes(request.resourceType())) {
      await route.continue();
      return;
    }
    const url = new URL(request.url());
    const sameOrigin = url.origin === frontend.origin;
    const method = request.method();
    const api = url.pathname.startsWith("/api/");
    const approvedApi =
      url.search === "" &&
      ((url.pathname === "/api/board" && method === "GET") ||
        (url.pathname === "/api/draft" &&
          privateRequest(request) &&
          (method === "POST" || (method === "PUT" && maySave))));
    if (
      !sameOrigin ||
      (api ? !approvedApi : !["GET", "HEAD"].includes(method))
    ) {
      await route.abort();
      expect(
        false,
        "Blocked non-local API traffic or an unapproved mutation",
      ).toBe(true);
      return;
    }
    // Keep validation ahead of context-level response holds used by regressions.
    await route.fallback();
  });
  const boardRead = page.waitForResponse((response) =>
    apiRequest(response.request(), page, "/api/board", "GET"),
  );
  const draftRead = page.waitForResponse((response) =>
    apiRequest(response.request(), page, "/api/draft", "POST"),
  );
  await page.goto("/");
  const [boardResponse, draftResponse] = await Promise.all([
    boardRead,
    draftRead,
  ]);
  for (const response of [boardResponse, draftResponse]) {
    expect(response.status()).toBe(200);
    expect(response.headers()["cache-control"]).toContain("no-store");
  }
  expect(privateRequest(draftResponse.request())).toBe(true);
  expect((await draftResponse.json()) === null).toBe(true);
  await apiExpect(page.getByTestId("draft-content")).toBeVisible();
  await apiExpect(sync(page)).toHaveText(syncText(0));
  maySave = true;
  expect(
    await page.evaluate(
      (key) => /^[a-f0-9]{64}$/.test(localStorage.getItem(key) ?? ""),
      CAPABILITY_KEY,
    ),
  ).toBe(true);
  const fingerprint = await capabilityFingerprint(page);
  expect(capabilityFingerprints.has(fingerprint)).toBe(false);
  capabilityFingerprints.add(fingerprint);
  // Capture the server-backed summary once, before any picks or filters. This
  // is independent of the table rows whose completeness we assert below.
  const available = stat(page, "Available players");
  await expect(available).toHaveText(/^\d+$/);
  const count = Number(await available.innerText());
  expect(Number.isSafeInteger(count)).toBe(true);
  expect(count).toBeGreaterThan(0);
  expect((await boardResponse.json()).players.length === count).toBe(true);
  initialPlayerCounts.set(page, count);
  await expect(rows(page)).toHaveCount(count);
  await expect(stat(page, "Overall pick")).toHaveText("01");
  await expect(page.getByLabel("Your slot", { exact: true })).toHaveValue("");
  await expect(page.getByRole("button", { name: "Undo pick" })).toBeDisabled();
});

test.describe("controlled polling clock", () => {
  const pendingReads = new WeakMap<Page, Set<Request>>();

  async function drainReads(page: Page) {
    const pending = pendingReads.get(page);
    if (!pending) throw new Error("Read tracking was not installed.");
    await apiExpect.poll(() => pending.size).toBe(0);
    // requestfinished/failed can precede the hook's JSON parsing and finally.
    // Yield a browser task and its microtasks without advancing frozen timers.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const channel = new MessageChannel();
          channel.port1.onmessage = () => {
            channel.port1.close();
            channel.port2.close();
            queueMicrotask(resolve);
          };
          channel.port2.postMessage(null);
        }),
    );
    await apiExpect.poll(() => pending.size).toBe(0);
  }

  test.use({
    page: async ({ page }, providePage) => {
      // Install before the outer beforeEach's goto, but keep time running:
      // pausing before Next hydration can strand the initial loading skeleton.
      await page.clock.install({ time: new Date("2026-10-31T12:00:00Z") });
      const pending = new Set<Request>();
      pendingReads.set(page, pending);
      const started = (request: Request) => {
        if (
          apiRequest(request, page, "/api/board", "GET") ||
          apiRequest(request, page, "/api/draft", "POST")
        ) {
          pending.add(request);
        }
      };
      const finished = (request: Request) => {
        pending.delete(request);
      };
      page.on("request", started);
      page.on("requestfinished", finished);
      page.on("requestfailed", finished);
      try {
        await providePage(page);
      } finally {
        page.off("request", started);
        page.off("requestfinished", finished);
        page.off("requestfailed", finished);
        pendingReads.delete(page);
      }
    },
  });

  test.beforeEach(async ({ page }) => {
    // Inner hooks run after the outer startup/API/capability assertions. Use
    // current virtual time plus headroom, not the fixture's old start time.
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(now + 60_000);
    await drainReads(page);
    // The jump may fire an in-flight read's timeout. One setup interval repairs
    // that clock-induced failure before test counters or response holds attach.
    await page.clock.runFor(4000);
    await drainReads(page);
    await apiExpect(sync(page)).toHaveText(syncText(0));
    await apiExpect(
      page.getByLabel("Your slot", { exact: true }),
    ).toBeEnabled();
  });

  test("polling and window focus recheck both same-origin APIs without saving", async ({
    page,
  }) => {
    await apiExpect(
      page.getByLabel("Your slot", { exact: true }),
    ).toBeEnabled();
    let writes = 0;
    const boardReads: Request[] = [];
    const draftReads: Request[] = [];
    page.on("request", (request) => {
      if (request.method() === "PUT") writes++;
      if (apiRequest(request, page, "/api/board", "GET"))
        boardReads.push(request);
      if (apiRequest(request, page, "/api/draft", "POST"))
        draftReads.push(request);
    });
    const assertReads = async (index: number) => {
      // Start the real-time wait only after clock advancement/focus dispatch
      // completes. Do not let a short waiter expire while evaluate is queued.
      await apiExpect
        .poll(() => [boardReads.length, draftReads.length])
        .toEqual([index + 1, index + 1]);
      expect(privateRequest(draftReads[index])).toBe(true);
      for (const request of [boardReads[index], draftReads[index]]) {
        const response = await request.response();
        expect(response?.status()).toBe(200);
      }
      // Enabled controls no longer imply a healthy background read finished.
      // Drain it before dispatching focus so refresh() cannot skip that event.
      await drainReads(page);
      await apiExpect(
        page.getByLabel("Your slot", { exact: true }),
      ).toBeEnabled();
      await apiExpect(sync(page)).toHaveText(syncText(0));
    };
    const pausedAt = await page.evaluate(() => Date.now());
    expect([boardReads.length, draftReads.length]).toEqual([0, 0]);
    // runFor fires the four-second interval and leaves the clock paused while
    // real MotherDuck requests finish. No extra interval can rescue the check.
    await page.clock.runFor(4000);
    await assertReads(0);
    expect(await page.evaluate(() => Date.now())).toBe(pausedAt + 4000);

    // Still paused: this separate pair must come from focus, not timer fallback.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await assertReads(1);
    expect(await page.evaluate(() => Date.now())).toBe(pausedAt + 4000);
    expect([boardReads.length, draftReads.length]).toEqual([2, 2]);
    expect(writes).toBe(0);
    await expect(rows(page)).toHaveCount(initialPlayerCount(page));
  });

  test("a verified draft stays editable during a background read and ignores its stale response after saving", async ({
    page,
    context,
  }) => {
    const slot = page.getByLabel("Your slot", { exact: true });
    await apiExpect(sync(page)).toHaveText(syncText(0));
    await apiExpect(slot).toBeEnabled();
    const count = initialPlayerCount(page);
    const name = await rows(page)
      .first()
      .getByRole("button", { name: /^View .+ details$/ })
      .innerText();
    const pick = playerRow(page, name).getByRole("button", {
      name: `Draft ${name} to my team`,
      exact: true,
    });
    await apiExpect(pick).toBeEnabled();
    const pausedAt = await page.evaluate(() => Date.now());
    let puts = 0;
    let heldRequest: Request | undefined;
    let oldReadConfirmed = false;
    let releaseHold!: () => void;
    const hold = new Promise<void>((resolve) => {
      releaseHold = resolve;
    });
    let finishHold!: () => void;
    const handled = new Promise<void>((resolve) => {
      finishHold = resolve;
    });
    const holdRead = async (route: Route) => {
      const request = route.request();
      if (request.method() === "PUT") {
        puts++;
        if (puts !== 1) {
          await route.abort();
          throw new Error(
            "Cancelling a background read must not replay a save.",
          );
        }
        await route.fallback();
        return;
      }
      if (request.method() !== "POST" || heldRequest) {
        await route.fallback();
        return;
      }
      heldRequest = request;
      try {
        // The page-level guard validates origin, capability and mutation opt-in
        // before reaching this context route. Capture one real, pre-save read.
        expect(apiRequest(request, page, "/api/draft", "POST")).toBe(true);
        expect(privateRequest(request)).toBe(true);
        const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
        try {
          oldReadConfirmed =
            response.status() === 200 &&
            response.headers()["cache-control"].includes("no-store") &&
            (await response.json()) === null;
          await hold;
          try {
            await route.fulfill({ response });
          } catch {
            // persist() cancels this browser fetch; only that cancellation may
            // make the deliberately late response impossible to deliver.
            expect(request.failure() !== null).toBe(true);
          }
        } finally {
          await response.dispose();
        }
      } catch {
        // Raw transport errors may include private request data. Never log them.
        throw new Error(
          "The controlled background-read response could not be handled.",
        );
      } finally {
        finishHold();
      }
    };
    await context.route("**/api/draft", holdRead);
    try {
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await apiExpect.poll(() => oldReadConfirmed).toBe(true);
      expect(puts).toBe(0);
      // The read cannot finish until releaseHold(). These must stay usable on
      // verified state, rather than waiting for every healthy refresh to finish.
      await apiExpect(slot).toBeEnabled();
      await apiExpect(pick).toBeEnabled();
      await expect(sync(page)).toHaveText(syncText(0));
      expect(await saved(page, () => pick.click())).toBe(1);
      expect(puts).toBe(1);

      releaseHold();
      await handled;
      await apiExpect.poll(() => Boolean(heldRequest?.failure())).toBe(true);
      // Do not advance the clock or reread: polling must not mask a rollback
      // from the held null response, nor rescue a stale refresh failure.
      await apiExpect(sync(page)).toHaveText(syncText(1));
      await apiExpect(slot).toBeEnabled();
      await apiExpect(
        page.getByRole("button", { name: "Undo pick", exact: true }),
      ).toBeEnabled();
      await expect(rows(page)).toHaveCount(count - 1);
      await expect(playerRow(page, name)).toHaveCount(0);
      await expect(stat(page, "Available players")).toHaveText(
        String(count - 1),
      );
      await expect(stat(page, "Overall pick")).toHaveText("02");
      await expect(stat(page, "Your roster")).toHaveText(/^1 \/ \d+$/);
      await page.getByLabel("View", { exact: true }).selectOption("mine");
      await expect(rows(page)).toHaveCount(1);
      await expect(
        playerRow(page, name).getByText("Your team", { exact: true }),
      ).toBeVisible();
      await expect(sync(page)).toHaveText(syncText(1));
      expect(await page.evaluate(() => Date.now())).toBe(pausedAt);
      expect(puts).toBe(1);
    } finally {
      // Release even when the editable-state assertions fail, then remove the
      // handler so no subsequent read can become stranded behind this gate.
      releaseHold();
      await context.unroute("**/api/draft", holdRead);
      if (heldRequest) await handled;
    }
  });
});

test("retained draft navigation during a committed save recovers without replaying the PUT", async ({
  page,
  context,
}) => {
  const previous = await revision(page);
  const count = initialPlayerCount(page);
  const view = page.getByLabel("View", { exact: true });
  // A non-default local filter proves we returned to the retained DraftRoom,
  // rather than masking the Activity bug with a fresh mount or a full reload.
  await view.selectOption("all");
  const name = await rows(page)
    .first()
    .getByRole("button", { name: /^View .+ details$/ })
    .innerText();
  const saving = page.getByText("Saving… changes appear after confirmation", {
    exact: true,
  });
  let puts = 0;
  let releaseHold!: () => void;
  const hold = new Promise<void>((resolve) => {
    releaseHold = resolve;
  });
  let reportCommit!: (confirmed: boolean) => void;
  const committed = new Promise<boolean>((resolve) => {
    reportCommit = resolve;
  });
  let finishHold!: () => void;
  const handled = new Promise<void>((resolve) => {
    finishHold = resolve;
  });
  const holdSave = async (route: Route) => {
    if (route.request().method() !== "PUT") {
      await route.fallback();
      return;
    }
    puts++;
    if (puts !== 1) {
      await route.abort();
      throw new Error("Navigation must not replay the interrupted save.");
    }
    try {
      // Page routes run first: the existing same-origin/capability/opt-in guard
      // must approve this request before falling through to this context route.
      // Fetch once, without redirects/retries; hold only the browser response.
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 });
      try {
        reportCommit(
          response.status() === 200 &&
            (await response.json()).revision === previous + 1,
        );
        await hold;
        try {
          await route.fulfill({ response });
        } catch {
          // Activity cleanup aborts the original fetch. An undeliverable late
          // response is expected only when that browser request actually failed.
          expect(route.request().failure() !== null).toBe(true);
        }
      } finally {
        await response.dispose();
      }
    } catch {
      reportCommit(false);
      // Never expose route.fetch errors: they can include private request data.
      throw new Error("The controlled save response could not be handled.");
    } finally {
      finishHold();
    }
  };
  await context.route("**/api/draft", holdSave);
  try {
    // saved()/pickFirst() intentionally do not apply here: the old effect must
    // never receive confirmation or announce a successful save before we leave.
    await playerRow(page, name)
      .getByRole("button", { name: `Draft ${name} to my team`, exact: true })
      .click();
    await apiExpect(saving).toBeVisible();
    expect(await committed).toBe(true);
    await apiExpect(saving).toBeVisible();
    await apiExpect(
      page.getByLabel("Your slot", { exact: true }),
    ).toBeDisabled();

    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await nav
      .getByRole("link", { name: "Sources & audit", exact: true })
      .click();
    // This regression checks recovery, not instant-navigation latency.
    await apiExpect(page).toHaveURL(/\/sources$/);
    await apiExpect(page.getByTestId("source-shell")).toBeVisible();
    await apiExpect(page.getByTestId("draft-content")).toBeHidden();
    await apiExpect(page.getByTestId("draft-content")).toBeAttached();

    const reread = page.waitForResponse((response) =>
      apiRequest(response.request(), page, "/api/draft", "POST"),
    );
    await nav.getByRole("link", { name: "Draft room", exact: true }).click();
    await apiExpect(page).toHaveURL(/\/$/);
    await apiExpect(page.getByTestId("draft-content")).toBeVisible();
    await apiExpect(view).toHaveValue("all");
    releaseHold();
    await handled;
    const response = await reread;
    expect(response.status()).toBe(200);
    expect((await response.json()).revision === previous + 1).toBe(true);

    // The original hook rereads this revision but leaves React's pending=true:
    // these assertions must fail there, not be rescued by a reload or new pick.
    await apiExpect(sync(page)).toHaveText(syncText(previous + 1));
    await apiExpect(saving).toBeHidden();
    for (const label of ["Undo pick", "Restore", "Reset"]) {
      await apiExpect(
        page.getByRole("button", { name: label, exact: true }),
      ).toBeEnabled();
    }
    await apiExpect(
      page.getByLabel("Your slot", { exact: true }),
    ).toBeEnabled();
    await expect(rows(page)).toHaveCount(count);
    await apiExpect(
      playerRow(page, name).getByText("Your team", { exact: true }),
    ).toBeVisible();
    await expect(stat(page, "Your roster")).toHaveText(/^1 \/ \d+$/);
    await expect(stat(page, "Overall pick")).toHaveText("02");
    await expect(stat(page, "Available players")).toHaveText(String(count - 1));
    await view.selectOption("available");
    await expect(rows(page)).toHaveCount(count - 1);
    await expect(playerRow(page, name)).toHaveCount(0);
    await apiExpect(
      rows(page)
        .first()
        .getByRole("button", { name: /^Draft / }),
    ).toBeEnabled();

    // Exercise one more reconciliation after releasing the stale response;
    // neither effect restart nor focus may automatically retry the write.
    const focused = page.waitForResponse((result) =>
      apiRequest(result.request(), page, "/api/draft", "POST"),
    );
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const refreshed = await focused;
    expect(refreshed.status()).toBe(200);
    expect((await refreshed.json()).revision === previous + 1).toBe(true);
    await apiExpect(
      page.getByLabel("Your slot", { exact: true }),
    ).toBeEnabled();
    await expect(sync(page)).toHaveText(syncText(previous + 1));
    expect(puts).toBe(1);
  } finally {
    releaseHold();
    if (puts > 0) await handled;
    await context.unroute("**/api/draft", holdSave);
  }
});

test("Mine, Taken and both Undo operations persist across reloads", async ({
  page,
}) => {
  const mine = await pickFirst(page, "mine");
  await reloadSaved(page, mine.revision);
  await expect(playerRow(page, mine.name)).toHaveCount(0);
  await expect(stat(page, "Available players")).toHaveText(
    String(initialPlayerCount(page) - 1),
  );
  await expect(stat(page, "Your roster")).toHaveText(/^1 \/ \d+$/);

  const taken = await pickFirst(page, "taken");
  await reloadSaved(page, taken.revision);
  await expect(stat(page, "Overall pick")).toHaveText("03");
  await expect(stat(page, "Available players")).toHaveText(
    String(initialPlayerCount(page) - 2),
  );
  await expect(playerRow(page, mine.name)).toHaveCount(0);
  await expect(playerRow(page, taken.name)).toHaveCount(0);

  await page.getByLabel("View", { exact: true }).selectOption("mine");
  await expect(rows(page)).toHaveCount(1);
  await expect(
    playerRow(page, mine.name).getByText("Your team", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("View", { exact: true }).selectOption("taken");
  await expect(rows(page)).toHaveCount(2);
  await expect(
    playerRow(page, taken.name).getByText("Taken", { exact: true }),
  ).toBeVisible();
  await expect(
    playerRow(page, mine.name).getByRole("button", { name: /^Draft / }),
  ).toHaveCount(0);
  await page.getByLabel("View", { exact: true }).selectOption("all");
  await expect(rows(page)).toHaveCount(initialPlayerCount(page));

  const undoTaken = await saved(page, () =>
    page.getByRole("button", { name: "Undo pick" }).click(),
  );
  await reloadSaved(page, undoTaken);
  await expect(playerRow(page, taken.name)).toBeVisible();
  await expect(playerRow(page, mine.name)).toHaveCount(0);
  await expect(stat(page, "Overall pick")).toHaveText("02");
  await expect(stat(page, "Your roster")).toHaveText(/^1 \/ \d+$/);

  const undoMine = await saved(page, () =>
    page.getByRole("button", { name: "Undo pick" }).click(),
  );
  await reloadSaved(page, undoMine);
  await expect(playerRow(page, mine.name)).toBeVisible();
  await expect(rows(page)).toHaveCount(initialPlayerCount(page));
  await expect(stat(page, "Your roster")).toHaveText(/^0 \/ \d+$/);
  await expect(page.getByRole("button", { name: "Undo pick" })).toBeDisabled();
  expect((await backup(page)).picks).toEqual([]);
});

test("last snake slot has consecutive round-one/two picks and survives reload", async ({
  page,
}) => {
  const slot = page.getByLabel("Your slot", { exact: true });
  const teams = (await slot.locator("option").count()) - 1;
  expect(teams).toBeGreaterThan(1);
  await saved(page, () => slot.selectOption(String(teams)));
  await expect(stat(page, "Your next pick")).toHaveText(String(teams));
  await expect(
    page.getByText(`${teams - 1} picks away`, { exact: true }),
  ).toBeVisible();

  for (let pick = 1; pick < teams; pick++) await pickFirst(page, "taken");
  await expect(stat(page, "Overall pick")).toHaveText(
    String(teams).padStart(2, "0"),
  );
  await expect(stat(page, "Your next pick")).toHaveText("On the clock");
  await pickFirst(page, "mine");
  await expect(stat(page, "Overall pick")).toHaveText(
    String(teams + 1).padStart(2, "0"),
  );
  await expect(page.getByText(/^Round 2 of \d+$/)).toBeVisible();
  await expect(stat(page, "Your next pick")).toHaveText("On the clock");
  const second = await pickFirst(page, "mine");
  await expect(stat(page, "Your next pick")).toHaveText(String(3 * teams));
  await reloadSaved(page, second.revision);
  await expect(slot).toHaveValue(String(teams));
  await expect(stat(page, "Your next pick")).toHaveText(String(3 * teams));
  await expect(stat(page, "Your roster")).toHaveText(/^2 \/ \d+$/);
});

test("search, every position, injury watch, empty views and sorting use real board data", async ({
  page,
}) => {
  const original = await rows(page).evaluateAll((elements) =>
    elements.map((row) => {
      const cells = row.querySelectorAll("td");
      const metadata = cells[1].querySelectorAll("span");
      return {
        name: cells[1].querySelector("button")!.textContent!.trim(),
        position: metadata[0].textContent!.trim(),
        team: metadata[1].textContent!.split(" · ")[0].trim(),
        watched: cells[5].textContent!.trim() !== "No designation",
      };
    }),
  );
  const names = () =>
    board(page).getByRole("button", { name: /^View .+ details$/ });
  const search = page.getByRole("searchbox", { name: "Search player or team" });
  const positions = page.getByRole("group", { name: "Filter by position" });
  for (const position of ["QB", "RB", "WR", "TE", "K", "DST"]) {
    const expected = original.filter((player) => player.position === position);
    expect(expected.length).toBeGreaterThan(0);
    await positions
      .getByRole("button", { name: position, exact: true })
      .click();
    await expect(
      positions.getByRole("button", { name: position, exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(names()).toHaveText(expected.map((player) => player.name));
  }
  await positions
    .getByRole("button", { name: "All positions", exact: true })
    .click();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await search.fill(`  ${original[0].name.toUpperCase()}  `);
  await expect(names()).toHaveText([original[0].name]);
  await search.fill(original[0].team.toLowerCase());
  const teamQuery = original[0].team.toLowerCase();
  await expect(names()).toHaveText(
    original
      .filter((player) =>
        `${player.name} ${player.team}`.toLowerCase().includes(teamQuery),
      )
      .map((player) => player.name),
  );
  await search.fill("not-a-real-player-9e21c");
  await expect(rows(page)).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "No players in this view." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(search).toHaveValue("");
  await expect(page.getByLabel("View", { exact: true })).toHaveValue("all");
  await expect(rows(page)).toHaveCount(initialPlayerCount(page));

  await page.getByLabel("View", { exact: true }).selectOption("watch");
  const watched = original.filter((player) => player.watched);
  expect(watched.length).toBeGreaterThan(0);
  expect(watched.length).toBeLessThan(initialPlayerCount(page));
  await expect(names()).toHaveText(watched.map((player) => player.name));
  for (const view of ["mine", "taken"]) {
    await page.getByLabel("View", { exact: true }).selectOption(view);
    await expect(rows(page)).toHaveCount(0);
    await expect(
      page.getByRole("heading", { name: "No players in this view." }),
    ).toBeVisible();
  }
  await page.getByLabel("View", { exact: true }).selectOption("available");
  await board(page).getByRole("button", { name: "Board", exact: true }).click();
  await expect(
    board(page).getByRole("columnheader", { name: "Board", exact: true }),
  ).toHaveAttribute("aria-sort", "descending");
  await expect(names()).toHaveText(
    [...original].reverse().map((player) => player.name),
  );
  await board(page).getByRole("button", { name: "Board", exact: true }).click();
  await expect(names()).toHaveText(original.map((player) => player.name));
  expect(await revision(page)).toBe(0);
});

test("player details show the selected player's research and restore keyboard focus", async ({
  page,
}) => {
  const row = rows(page).first();
  const opener = row.getByRole("button", { name: /^View .+ details$/ });
  const name = await opener.innerText();
  const planningPoints = await row.getByRole("cell").nth(3).innerText();
  const tier = await row.getByRole("cell").nth(2).innerText();
  await opener.click();
  const dialog = page.getByRole("dialog", { name, exact: true });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("heading", { name, exact: true }),
  ).toBeVisible();
  await expect(dialog.getByText(/Board #1$/)).toBeVisible();
  await expect(dialog.getByText(new RegExp(`Tier ${tier}`))).toBeVisible();
  const value = dialog.locator("section").filter({
    has: page.getByRole("heading", { name: "PPR value", exact: true }),
  });
  await expect(value.getByText(planningPoints, { exact: true })).toBeVisible();
  for (const heading of [
    "Availability & developments",
    "Historical production · regular season",
    "Injury history",
    "Offensive context",
  ]) {
    await expect(
      dialog.getByRole("heading", { name: heading, exact: true }),
    ).toBeAttached();
  }
  const links = await dialog.getByRole("link").evaluateAll((elements) =>
    elements.map((link) => ({
      href: link.getAttribute("href"),
      target: link.getAttribute("target"),
      rel: link.getAttribute("rel"),
    })),
  );
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    expect(link.href).toMatch(/^https:\/\//);
    expect(link.target).toBe("_blank");
    expect(link.rel).toContain("noopener");
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.press("Enter");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await revision(page)).toBe(0);
});

test("downloaded backup restores picks and slot only after confirmation", async ({
  page,
}) => {
  await saved(page, () =>
    page.getByLabel("Your slot", { exact: true }).selectOption("3"),
  );
  const mine = await pickFirst(page, "mine");
  const taken = await pickFirst(page, "taken");
  const original = await backup(page);
  expect(original).toMatchObject({
    version: 1,
    seat: 3,
    picks: [{ owner: "mine" }, { owner: "taken" }],
  });
  expect(original.boardId).toEqual(expect.any(String));
  expect(Object.keys(original).sort()).toEqual([
    "boardId",
    "league",
    "picks",
    "season",
    "seat",
    "version",
  ]);
  const changedRevision = await saved(page, () =>
    page.getByRole("button", { name: "Undo pick" }).click(),
  );
  const changed = await backup(page);
  expect(changed.picks).toEqual(original.picks.slice(0, 1));

  await upload(page, JSON.stringify(original));
  const dialog = page.getByRole("dialog", {
    name: "Restore this draft backup?",
  });
  await expect(dialog).toContainText("Validated version-1 backup: 2 picks.");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(await revision(page)).toBe(changedRevision);
  expect(await backup(page)).toEqual(changed);

  await upload(page, JSON.stringify(original));
  const safetyBackup = page.waitForEvent("download");
  const restoredRevision = await saved(page, () =>
    dialog.getByRole("button", { name: "Back up & restore" }).click(),
  );
  expect(await downloadJson(await safetyBackup)).toEqual(changed);
  await expect(dialog).toHaveCount(0);
  await reloadSaved(page, restoredRevision);
  await expect(page.getByLabel("Your slot", { exact: true })).toHaveValue("3");
  await expect(stat(page, "Overall pick")).toHaveText("03");
  await page.getByLabel("View", { exact: true }).selectOption("taken");
  await expect(rows(page)).toHaveCount(2);
  await expect(
    playerRow(page, mine.name).getByText("Your team", { exact: true }),
  ).toBeVisible();
  await expect(
    playerRow(page, taken.name).getByText("Taken", { exact: true }),
  ).toBeVisible();
  expect(await backup(page)).toEqual(original);
});

test("malformed and invalid backups cannot replace a persisted draft", async ({
  page,
}) => {
  const mine = await pickFirst(page, "mine");
  const original = await backup(page);
  const invalidBackups = [
    { contents: "{not json", error: "Backup is not valid JSON." },
    {
      contents: JSON.stringify({ ...original, version: 2 }),
      error: "Unsupported draft backup version.",
    },
    {
      contents: JSON.stringify({
        ...original,
        picks: [...original.picks, ...original.picks],
      }),
      error: "Backup contains an unknown or duplicate pick, or invalid owner.",
    },
    {
      contents: JSON.stringify({
        ...original,
        picks: [{ ...original.picks[0], owner: "other" }],
      }),
      error: "Backup contains an unknown or duplicate pick, or invalid owner.",
    },
    {
      contents: JSON.stringify({ ...original, boardId: "another-snapshot" }),
      error:
        "This draft belongs to a different board snapshot. Start a new draft or explicitly import a legacy backup.",
    },
  ];
  for (const invalid of invalidBackups) {
    await upload(page, invalid.contents);
    const alert = page.getByRole("alert").filter({ hasText: invalid.error });
    await expect(alert).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await revision(page)).toBe(mine.revision);
    expect(await backup(page)).toEqual(original);
    await alert.getByRole("button", { name: "Dismiss" }).click();
  }
  await reloadSaved(page, mine.revision);
  expect(await backup(page)).toEqual(original);
  await page.getByLabel("View", { exact: true }).selectOption("mine");
  await expect(playerRow(page, mine.name)).toBeVisible();
});

test("reset cancellation preserves state; confirmation backs up and clears picks and slot", async ({
  page,
}) => {
  const fingerprint = await capabilityFingerprint(page);
  await saved(page, () =>
    page.getByLabel("Your slot", { exact: true }).selectOption("2"),
  );
  const mine = await pickFirst(page, "mine");
  const original = await backup(page);
  const reset = page.getByRole("button", { name: "Reset", exact: true });
  const dialog = page.getByRole("dialog", { name: "Reset every pick?" });
  await reset.click();
  await expect(dialog).toContainText(
    "All picks and your slot will be cleared.",
  );
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await reloadSaved(page, mine.revision);
  expect(await backup(page)).toEqual(original);
  await reset.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await revision(page)).toBe(mine.revision);
  await reset.click();
  const safetyBackup = page.waitForEvent("download");
  const resetRevision = await saved(page, () =>
    dialog.getByRole("button", { name: "Back up & reset" }).click(),
  );
  expect(await downloadJson(await safetyBackup)).toEqual(original);
  await reloadSaved(page, resetRevision);
  await expect(page.getByLabel("Your slot", { exact: true })).toHaveValue("");
  await expect(rows(page)).toHaveCount(initialPlayerCount(page));
  await expect(stat(page, "Overall pick")).toHaveText("01");
  await expect(stat(page, "Your next pick")).toHaveText("Set slot");
  await expect(stat(page, "Your roster")).toHaveText(/^0 \/ \d+$/);
  await expect(page.getByRole("button", { name: "Undo pick" })).toBeDisabled();
  expect((await capabilityFingerprint(page)) === fingerprint).toBe(true);
  expect(await backup(page)).toEqual({ ...original, seat: null, picks: [] });
});

test.describe("mobile", () => {
  test.use({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });

  test("board scrolling stays contained and navigation preserves the private draft", async ({
    page,
  }) => {
    await expectNoPageOverflow(page);
    const scroller = page.getByRole("region", {
      name: "Scrollable player draft board",
    });
    expect(
      await scroller.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      ),
    ).toBe(true);
    const mine = await pickFirst(page, "mine");
    expect(
      await scroller.evaluate((element) => element.scrollLeft),
    ).toBeGreaterThan(0);
    await expectNoPageOverflow(page);
    const nav = page.getByRole("navigation", { name: "Main navigation" });
    await nav.getByRole("link", { name: "Sources & audit" }).click();
    await expect(page).toHaveURL(/\/sources$/);
    await expect(page.getByTestId("sources-content")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Source manifest", exact: true }),
    ).toBeVisible();
    await expectNoPageOverflow(page);
    await nav.getByRole("link", { name: "Methodology" }).click();
    await expect(page).toHaveURL(/\/methodology$/);
    await expect(
      page.getByRole("heading", { name: "A board with a point of view." }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Make changes deliberately." }),
    ).toBeVisible();
    await expectNoPageOverflow(page);
    await nav.getByRole("link", { name: "Draft room", exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("draft-content")).toBeVisible();
    await expect(sync(page)).toBeVisible();
    await apiExpect(sync(page)).toHaveText(syncText(mine.revision));
    await expect(page.getByLabel("View", { exact: true })).toBeVisible();
    await page.getByLabel("View", { exact: true }).selectOption("mine");
    await expect(rows(page)).toHaveCount(1);
    await expect(
      playerRow(page, mine.name).getByText("Your team", { exact: true }),
    ).toBeVisible();
    await expectNoPageOverflow(page);
    await reloadSaved(page, mine.revision);
    await expect(stat(page, "Your roster")).toHaveText(/^1 \/ \d+$/);
    await expectNoPageOverflow(page);
  });
});
