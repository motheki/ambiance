import { beforeEach, expect, mock, test } from "bun:test";
// Process isolated: the data cache is replaced by a map that never expires.
type Read = (...args: unknown[]) => Promise<unknown>;
const entries = new Map<string, { value: unknown; revalidate: number; tags: string[] }>();
mock.module("next/cache", () => ({
  unstable_cache:
    (read: Read, keys: string[], options: { revalidate: number; tags: string[] }): Read =>
    async (...args) => {
      const key = JSON.stringify([keys, args]);
      const hit = entries.get(key);
      if (hit) return hit.value;
      const value = await read(...args);
      entries.set(key, { value, ...options });
      return value;
    },
}));
const { cached, cachedBySettled } = await import("../../src/lib/football/data-cache");
const entry = (...keys: unknown[]) => entries.get(JSON.stringify(keys));
beforeEach(() => entries.clear());

test("a read is stored under its name and arguments, with that call's lifetime and tags", async () => {
  const read = mock(async (id: string, season?: number) => ({ id, season }));
  const team = cached(
    "team",
    (_id: string, season?: number) => ({
      life: { revalidate: season ? 86400 : 300 },
      tags: [`season:${season}`],
    }),
    read,
  );
  expect(await team("7", 2024)).toEqual({ id: "7", season: 2024 });
  expect(await team("7", 2024)).toEqual({ id: "7", season: 2024 });
  expect(await team("7")).toEqual({ id: "7", season: undefined });
  expect(read).toHaveBeenCalledTimes(2);
  expect(entry(["team"], ["7", 2024])).toMatchObject({ revalidate: 86400, tags: ["season:2024"] });
  expect(entry(["team"], ["7"])).toMatchObject({ revalidate: 300, tags: ["season:undefined"] });
});

const lives = { settled: { revalidate: 86400 }, open: { revalidate: 300 } };
test("a result that is not settled is read once and kept for the short lifetime", async () => {
  const read = mock(async (id: string) => ({ id, final: false }));
  const game = cachedBySettled(
    "game",
    (id) => [`game:${id}`],
    lives,
    (result) => result.final,
    read,
  );
  expect(await game("1")).toEqual({ id: "1", final: false });
  expect(await game("1")).toEqual({ id: "1", final: false });
  expect(read).toHaveBeenCalledTimes(1);
  expect(entry(["game", "settled"], ["1"])).toEqual({
    value: null,
    revalidate: 86400,
    tags: ["game:1"],
  });
  expect(entry(["game"], ["1"])).toEqual({
    value: { id: "1", final: false },
    revalidate: 300,
    tags: ["game:1"],
  });
});

test("a settled result is kept for the long lifetime alone", async () => {
  const read = mock(async (id: string) => ({ id, final: true }));
  const game = cachedBySettled(
    "game",
    (id) => [`game:${id}`],
    lives,
    (result) => result.final,
    read,
  );
  expect(await game("2")).toEqual({ id: "2", final: true });
  expect(await game("2")).toEqual({ id: "2", final: true });
  expect(read).toHaveBeenCalledTimes(1);
  expect(entry(["game", "settled"], ["2"])?.revalidate).toBe(86400);
  expect(entry(["game"], ["2"])).toBeUndefined();
});

test("lifetimes may depend on the call's arguments", async () => {
  const season = cachedBySettled(
    "season",
    () => [],
    (year: number) => ({
      settled: { revalidate: year < 2026 ? 86400 : 300 },
      open: { revalidate: 60 },
    }),
    (result) => result.settled,
    async (year: number) => ({ year, settled: year !== 1999 }),
  );
  await season(1966);
  await season(2026);
  await season(1999);
  expect(entry(["season", "settled"], [1966])?.revalidate).toBe(86400);
  expect(entry(["season", "settled"], [2026])?.revalidate).toBe(300);
  expect(entry(["season"], [1999])?.revalidate).toBe(60);
});

test("a read that throws stores nothing", async () => {
  const read = mock(async (_id: string): Promise<{ final: boolean }> => {
    throw new Error("missing");
  });
  const game = cachedBySettled(
    "game",
    () => [],
    lives,
    (result) => result.final,
    read,
  );
  await expect(game("3")).rejects.toThrow("missing");
  expect(read).toHaveBeenCalledTimes(1);
  expect(entries.size).toBe(0);
});
