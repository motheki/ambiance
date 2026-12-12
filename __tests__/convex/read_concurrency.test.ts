import { contentHash, type Content } from "../../convex/compact";
import { expect, test, vi } from "vite-plus/test";
import { Snapshot, ReadBudget, readMany, type ActiveSeason } from "../../convex/read";
import type { QueryCtx } from "../../convex/_generated/server";

test("parallel content consumers share one database read and one budget charge", async () => {
  const data: Content = { kind: "list", pages: [], count: 0 };
  const hash = await contentHash("test-list", data, 3);
  const unique = vi.fn(async () => ({ key: "test-list", hash, data }));
  const ctx = {
    db: { query: () => ({ withIndex: () => ({ unique }) }) },
  } as unknown as QueryCtx;
  const budget = new ReadBudget();
  const check = vi.spyOn(budget, "check");
  const decoded = vi.spyOn(budget, "decoded");
  const reader = new Snapshot(ctx, { season: 2026 } as ActiveSeason, budget);
  const results = await Promise.all(Array.from({ length: 25 }, () => reader.hash(hash)));
  expect(results).toEqual(Array(25).fill(data));
  expect(unique).toHaveBeenCalledTimes(1);
  expect(check).toHaveBeenCalledTimes(1);
  expect(decoded).toHaveBeenCalledTimes(1);
});

test("read batches preserve order and bound concurrency", async () => {
  let active = 0,
    peak = 0;
  const result = await readMany(
    Array.from({ length: 25 }, (_, i) => i),
    async (i) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 8 - (i % 8)));
      active--;
      return i;
    },
  );
  expect(result).toEqual(Array.from({ length: 25 }, (_, i) => i));
  expect(peak).toBeGreaterThan(1);
  expect(peak).toBeLessThanOrEqual(8);
});

test("shared failures reject every reader without returning partial content", async () => {
  const unique = vi.fn(async () => null);
  const ctx = {
    db: { query: () => ({ withIndex: () => ({ unique }) }) },
  } as unknown as QueryCtx;
  const reader = new Snapshot(ctx, { season: 2026 } as ActiveSeason);
  const results = await Promise.allSettled([reader.hash("missing"), reader.hash("missing")]);
  expect(results.every((result) => result.status === "rejected")).toBe(true);
  expect(unique).toHaveBeenCalledTimes(1);
});
