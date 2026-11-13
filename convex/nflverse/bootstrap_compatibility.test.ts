/// <reference types="vite/client" />
import { expect, test } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { internal } from "../_generated/api";
import { emptyCounts } from "../native";
import { REFRESH_WRITER_PROTOCOL } from "./source_revision";

const modules = import.meta.glob([
  "/convex/**/*.ts",
  "/convex/_generated/*.js",
  "!/convex/**/*.test.ts",
]);
test.each([false, true])(
  "legacy native metadata remains readable and cleanup-inert (receipt=%s)",
  async (marked) => {
    const t = convexTest(schema, modules);
    const ids = await t.run(async (ctx) => {
      const ledger = await ctx.db.insert("footballRefreshLedger", {
        deployment: "synthetic-pelican-449",
        month: "2026-11",
        floorBytes: 1_000_000_000,
        reservedThrough: 123,
        lifecycle: { outstandingGenerations: 0, legacyUntracked: true },
        bootstrapCertification: {
          writerProtocol: REFRESH_WRITER_PROTOCOL,
          startedAt: 1,
          maintenance: {
            spentBytes: 16_000_000,
            pages: 11,
            schedulerRows: 1000,
            cursor: null,
            scanBefore: 10,
            scannedBefore: 10,
          },
        },
      });
      const generation = await ctx.db.insert("footballGenerations", {
        season: 2025,
        state: "failed",
        startedAt: "2026-01-01T00:00:00Z",
        finishedAt: "2026-01-02T00:00:00Z",
        error: "historical native failure",
        metadata: null,
        expected: null,
        counts: {
          ...emptyCounts(),
          players: 3210,
          plays: 168000,
          statistics: 14000,
        },
        nextBatch: 423,
        availableMetrics: [],
        sourceFingerprint: null,
        ...(marked
          ? {
              inertReceipt: {
                version: 1 as const,
                verifiedAt: 123,
                accountedBytes: 64000,
              },
              refreshLedger: ledger,
              refreshWorkOpen: false,
            }
          : {}),
      });
      const pointer = await ctx.db.insert("footballSeasons", {
        season: 2025,
        active: null,
        pending: null,
      });
      return { ledger, generation, pointer };
    });
    const read = () =>
      t.run(async (ctx) => ({
        ledger: await ctx.db.get(ids.ledger),
        generation: await ctx.db.get(ids.generation),
        pointer: await ctx.db.get(ids.pointer),
      }));
    const before = await read();
    expect(
      (await t.query(internal.nflverse.storage.status, { season: 2025 }))
        .latest,
    ).toEqual(before.generation);
    expect(
      await t.mutation(internal.nflverse.storage.cleanup, {
        generation: ids.generation,
      }),
    ).toBe(true);
    expect(await read()).toEqual(before);
  },
);
