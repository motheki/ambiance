import { expect, test } from "bun:test";
import {
  CORE,
  createEspnClient,
  paginatedRefs,
  sourceUrl,
} from "../../src/lib/football/espn";
import { collectBatch } from "../../src/lib/football/ingest";
import { page, summary } from "../fixtures/football";
const url = `${CORE}/seasons/2025/types/2/events`;
function source(responses: Response[]) {
  let time = 0,
    calls = 0;
  const sleeps: number[] = [];
  const client = createEspnClient({
    fetch: async () => {
      calls++;
      return responses.shift()!;
    },
    now: () => time,
    sleep: async (ms) => {
      sleeps.push(ms);
      time += ms;
    },
    deadline: 100_000,
  });
  return { client, sleeps, calls: () => calls };
}
test("HTTPS host/path allowlist rejects private refs, credentials, redirects and non-ESPN", () => {
  expect(sourceUrl(url.replace("https:", "http:"))).toBe(url);
  for (const u of [
    "http://sports.core.api.espn.pvt/v2/a",
    "https://github.com/nflverse/x",
    "https://site.api.espn.com.evil.test/a",
    "https://x:y@site.api.espn.com/apis/site/v2/sports/football/nfl/teams",
    "https://site.api.espn.com:444/apis/site/v2/sports/football/nfl/teams",
    "file:///etc/passwd",
  ])
    expect(() => sourceUrl(u)).toThrow();
});
test("pagination consumes all pages and validates count, duplicate refs, index drift", async () => {
  const c = source([
    Response.json(page(["1", "2"], 3, 1, 2)),
    Response.json(page(["3"], 3, 2, 2)),
  ]);
  expect(await paginatedRefs(c.client, url)).toHaveLength(3);
  for (const pages of [
    [page(["1"], 2, 1, 2)],
    [page(["1", "1"])],
    [page(["1"], 2, 1, 1), page(["2"], 3, 2, 1)],
  ]) {
    const bad = source(pages.map((p) => Response.json(p)));
    await expect(paginatedRefs(bad.client, url)).rejects.toThrow();
  }
});
test("empty index differs from unsupported summary and bounded resume", async () => {
  const c = source([
    Response.json(page(["401", "402"])),
    Response.json(summary("401")),
  ]);
  const batch = await collectBatch(c.client, 2025, 2, 1, undefined, {
    now: () => Date.UTC(2026, 9, 31),
  });
  expect(batch.checkpoint.nextOffset).toBe(1);
  expect(batch.checkpoint.complete).toBe(false);
  expect(batch.games).toHaveLength(1);
  const next = source([
    Response.json(page(["401", "402"])),
    new Response(null, { status: 404 }),
  ]);
  const resumed = await collectBatch(
    next.client,
    2025,
    2,
    1,
    batch.checkpoint,
    { now: () => Date.UTC(2026, 9, 31) },
  );
  expect(resumed.checkpoint.complete).toBe(true);
  expect(resumed.games).toHaveLength(0);
  expect(resumed.validations[0].code).toBe("SUMMARY_UNSUPPORTED");
  const empty = source([Response.json(page([]))]);
  expect((await collectBatch(empty.client, 1922, 2, 1)).status).toBe("empty");
  const missing = source([new Response(null, { status: 404 })]);
  expect((await collectBatch(missing.client, 1922, 2, 1)).status).toBe(
    "unsupported",
  );
});
test("429 backoff respects Retry-After and throttles requests", async () => {
  const s = source([
    new Response(null, { status: 429, headers: { "Retry-After": "2" } }),
    Response.json({ ok: true }),
  ]);
  expect(await s.client.get(url)).toEqual({ ok: true });
  expect(s.sleeps).toContain(2000);
  expect(s.calls()).toBe(2);
});
test("403 halts the client; redirect is never followed; long backoff stops", async () => {
  const denied = source([new Response(null, { status: 403 })]);
  await expect(denied.client.get(url)).rejects.toThrow();
  await expect(denied.client.get(url)).rejects.toThrow();
  expect(denied.calls()).toBe(1);
  const redirect = source([
    new Response(null, {
      status: 302,
      headers: { Location: "https://evil.test" },
    }),
  ]);
  await expect(redirect.client.get(url)).rejects.toThrow();
  expect(redirect.calls()).toBe(1);
  const retry = source([
    new Response(null, { status: 429, headers: { "Retry-After": "3600" } }),
  ]);
  await expect(retry.client.get(url)).rejects.toThrow();
  expect(retry.calls()).toBe(1);
});
test("request and body budgets are hard limits", async () => {
  const client = createEspnClient({ maxRequests: 0 });
  await expect(client.get(url)).rejects.toThrow();
  const big = source([new Response("x".repeat(8 * 1024 * 1024 + 1))]);
  await expect(big.client.get(url)).rejects.toThrow();
});
