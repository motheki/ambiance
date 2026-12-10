import { beforeEach, expect, mock, test } from "bun:test";

// Process-isolated: the real route and server adapter, stubbing only Convex and the cache.
const suggest = mock<(input: unknown) => Promise<unknown>>(async () => [
  {
    league: "nfl",
    kind: "player",
    id: "00-0019596",
    name: "Tom Brady",
    detail: "QB · Tampa Bay Buccaneers · 2000–2022",
    image: null,
    href: "/nfl/players/00-0019596",
  },
]);
// Stands in for the data cache: runs the read, and records an entry only for a
// read that returned, as the cache stores nothing for one that throws.
const stored = mock<(keys: string[], options: unknown) => void>(() => {});
type Read = (...args: unknown[]) => Promise<unknown>;
const unstable_cache =
  (read: Read, keys: string[], options: unknown): Read =>
  async (...args) => {
    const result = await read(...args);
    stored(keys, options);
    return result;
  };
mock.module("server-only", () => ({}));
mock.module("next/cache", () => ({ unstable_cache, revalidateTag: mock() }));
mock.module("../../src/lib/convex-store", () => ({
  createConvexNflStore: () => ({}),
  answerConvexQuestion: mock(),
  suggestConvex: suggest,
}));
const { GET } = await import("../../src/app/api/search/suggest/route");
const get = (query: string) => GET(new Request(`http://localhost/api/search/suggest?${query}`));
beforeEach(() => {
  suggest.mockClear();
  stored.mockClear();
});

test("returns the contract shape with shared-cache headers", async () => {
  const response = await get("q=%20Tom%20%20Brady%20&league=nfl&limit=5");
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe(
    "public, s-maxage=300, stale-while-revalidate=3600",
  );
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  const body = (await response.json()) as { query: string; suggestions: unknown[] };
  expect(body.query).toBe("Tom Brady");
  expect(body.suggestions[0]).toEqual({
    league: "nfl",
    kind: "player",
    id: "00-0019596",
    name: "Tom Brady",
    detail: "QB · Tampa Bay Buccaneers · 2000–2022",
    image: null,
    href: "/nfl/players/00-0019596",
  });
  // The cache key is the normalized query.
  expect(suggest).toHaveBeenCalledWith({
    q: "tom brady",
    league: "nfl",
    limit: 5,
  });
  expect(stored).toHaveBeenCalledWith(["search:suggest"], {
    revalidate: 300,
    tags: ["search", "football", "football:cross-season", "cfb"],
  });
});

test("defaults to all leagues and eight suggestions", async () => {
  await get("q=allen");
  expect(suggest).toHaveBeenCalledWith({ q: "allen", league: "all", limit: 8 });
});

test("short queries are empty without a backend read", async () => {
  for (const query of ["", "q=", "q=a", "q=%20%20b%20", "q=.a", "league=college"]) {
    const response = await get(query);
    expect(response.status).toBe(200);
    expect(((await response.json()) as { suggestions: unknown[] }).suggestions).toEqual([]);
  }
  expect(suggest).not.toHaveBeenCalled();
});

test("invalid parameters are a 400 with no trace and no read", async () => {
  for (const query of [
    "q=a&q=b",
    "q=tom&league=nba",
    "q=tom&league=",
    "q=tom&limit=0",
    "q=tom&limit=13",
    "q=tom&limit=2.5",
    "q=tom&limit=-1",
    "q=tom&limit=",
    "q=tom&season=2025",
    `q=${"x".repeat(65)}`,
  ]) {
    const response = await get(query);
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({
      code: "INVALID_SEARCH",
      message: "Invalid football request.",
    });
  }
  expect(suggest).not.toHaveBeenCalled();
});

test("a backend failure is a redacted, uncached 503", async () => {
  suggest.mockRejectedValueOnce(new Error("private-backend stack"));
  const response = await get("q=allen");
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.text()).not.toContain("private-backend");
});
