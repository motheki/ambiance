"use node";
import { createHash } from "node:crypto";
import type { FunctionReference, FunctionArgs, FunctionReturnType } from "convex/server";
import type { Id } from "../_generated/dataModel";
import { internal } from "../_generated/api";
import { consumeSeason, type SeasonInput } from "./model";
import { documents } from "./documents";
import * as n from "../native";

// Leave time to record failure before the action runtime terminates. This is
// not durable orchestration: a failed invocation must start a fresh generation.
export const REFRESH_BUDGET_MS = 8 * 60 * 1000;

type RefreshContext = {
  runMutation<R extends FunctionReference<"mutation", "internal">>(
    ref: R,
    args: FunctionArgs<R>,
  ): Promise<FunctionReturnType<R>>;
};
/** The production action's complete path; the fetch boundary is injectable offline. */
export async function runRefresh(
  ctx: RefreshContext,
  season: number,
  fetchSeason: (season: number) => Promise<SeasonInput>,
): Promise<{
  season: number;
  generation: Id<"footballGenerations">;
  counts: n.Counts;
}> {
  const deadline = Date.now() + REFRESH_BUDGET_MS;
  const checkDeadline = () => {
    if (Date.now() >= deadline) throw new Error("REFRESH_TIME_BUDGET_EXCEEDED");
  };
  const generation: Id<"footballGenerations"> = await ctx.runMutation(
    internal.nflverse.storage.begin,
    { season },
  );
  try {
    let input: SeasonInput | null = { ...(await fetchSeason(season)) };
    checkDeadline();
    if (input.season !== season) throw new Error("SOURCE_SEASON_MISMATCH");
    const hash = createHash("sha256");
    let inputBytes = 0;
    for (const [key, value] of Object.entries(input)) {
      hash.update(key);
      hash.update("\n");
      for (const item of Array.isArray(value) ? value : [value]) {
        const text = JSON.stringify(item);
        inputBytes += Buffer.byteLength(text);
        if (inputBytes > 128 * 1024 * 1024) throw new Error("SEASON_INPUT_TOO_LARGE");
        hash.update(text);
        hash.update("\n");
      }
    }
    const sourceFingerprint = hash.digest("hex");
    const projection = consumeSeason(input),
      expected = n.emptyCounts();
    // Do not retain the all-history bios and decoded source rows across the
    // hundreds of awaited writes. The projection contains domain values only.
    input = null;
    if (projection.excludedAnonymousStatRows)
      console.info("Excluded anonymous zero-only weekly rows", {
        season,
        count: projection.excludedAnonymousStatRows,
      });
    let totalBytes = 0,
      totalRows = 0;
    // Validate the complete bounded plan before writing the first domain row.
    for (const row of documents(projection)) {
      // Buffer.byteLength measures UTF-8 without allocating one Uint8Array per
      // document. The shared mutation helper must also work outside Node.
      const size = Buffer.byteLength(JSON.stringify(row));
      if (
        size > n.DOCUMENT_BYTES ||
        (totalBytes += size) > 128 * 1024 * 1024 ||
        ++totalRows > n.MAX_ROWS
      )
        throw new Error("SEASON_PROJECTION_TOO_LARGE");
      expected[row.kind]++;
    }
    const availableMetrics = [
      ...new Set(
        Object.entries(projection.statistics)
          .filter(([, rows]) => rows.length)
          .map(([key]) => key.split("/").slice(1, 3).join("/")),
      ),
    ].sort();
    checkDeadline();
    await ctx.runMutation(internal.nflverse.storage.plan, {
      generation,
      metadata: projection.season,
      expected,
      availableMetrics,
      sourceFingerprint,
    });
    let rows: n.NativeRow[] = [],
      bytes = 2,
      batch = 0;
    async function flush() {
      if (!rows.length) return;
      checkDeadline();
      await ctx.runMutation(internal.nflverse.storage.put, {
        generation,
        batch,
        rows,
      });
      batch++;
      rows = [];
      bytes = 2;
    }
    for (const row of documents(projection)) {
      const size = Buffer.byteLength(JSON.stringify(row)) + 1;
      if (rows.length >= n.BATCH_ROWS || bytes + size > n.BATCH_BYTES) await flush();
      rows.push(row);
      bytes += size;
    }
    await flush();
    checkDeadline();
    await ctx.runMutation(internal.nflverse.storage.activate, { generation });
    return { season, generation, counts: expected };
  } catch (error) {
    await ctx.runMutation(internal.nflverse.storage.fail, {
      generation,
      error: error instanceof Error ? error.message : "Refresh failed",
    });
    throw error;
  }
}
