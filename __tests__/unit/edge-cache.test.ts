import { expect, test } from "vite-plus/test";
import {
  ASK_EACH_TIME,
  EDGE_HEADER,
  KEPT,
  keptAtEdge,
  withEdgeCache,
} from "../../src/lib/edge-cache";

const get = (path: string, method = "GET") =>
  new Request(`https://site.example${path}`, { method });
const answer = (status: number, headers: Record<string, string> = {}) =>
  new Response(status === 200 ? "page" : null, { status, headers });

test("a page, a missing page and a redirect are kept, each under its own address", () => {
  for (const status of [200, 404, 307, 308])
    expect(keptAtEdge(get("/nfl/leaders?season=2026"), answer(status))).toBe(true);
  expect(keptAtEdge(get("/", "HEAD"), answer(200))).toBe(true);
});

test("a refusal, an error and an answer to anything but a read are never kept", () => {
  // A declared bot's 403 would otherwise answer the next visitor to that page.
  for (const status of [401, 403, 429, 500, 503])
    expect(keptAtEdge(get("/college"), answer(status))).toBe(false);
  expect(keptAtEdge(get("/nfl", "POST"), answer(200))).toBe(false);
  expect(keptAtEdge(get("/nfl"), answer(200, { "set-cookie": "a=b" }))).toBe(false);
});

test("the API and built files keep the lifetimes they set themselves", () => {
  const own = { "cache-control": "public, max-age=60, s-maxage=300" };
  for (const path of ["/api/nfl?season=2026", "/_next/static/chunks/a.js"]) {
    const response = answer(200, own);
    expect(withEdgeCache(get(path), response)).toBe(response);
  }
});

test("a kept page tells Cloudflare how long and the browser to ask each time", async () => {
  const rendered = answer(200, {
    "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate",
    vary: "RSC",
  });
  const kept = withEdgeCache(get("/nfl/players/00-0000001?season=2026"), rendered);
  expect(kept.headers.get(EDGE_HEADER)).toBe(KEPT);
  expect(kept.headers.get("cache-control")).toBe(ASK_EACH_TIME);
  // Cloudflare keeps a page and its navigation payload apart by this header.
  expect(kept.headers.get("vary")).toBe("RSC");
  expect(await kept.text()).toBe("page");

  const refused = answer(403, { "cache-control": "no-store" });
  expect(withEdgeCache(get("/college"), refused)).toBe(refused);
});
