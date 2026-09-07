import { ConvexError } from "convex/values";
import type { QueryCtx } from "./_generated/server";

// Enforced at import time, so both the read count and aggregate response are bounded.
export const MAX_PLAYERS = 2000;
export const IMPORT_BATCH_SIZE = 25;
export const MAX_METADATA_BYTES = 256 * 1024;
export const MAX_PLAYER_BYTES = 32 * 1024;
export const MAX_BOARD_BYTES = 4 * 1024 * 1024;
export const jsonBytes = (value: unknown): number =>
  new TextEncoder().encode(JSON.stringify(value)).byteLength;

export async function currentSnapshot(ctx: Pick<QueryCtx, "db">) {
  const head = await ctx.db
    .query("boardHeads")
    .withIndex("by_key", (q) => q.eq("key", "current"))
    .unique();
  if (!head) return null;
  const snapshot = await ctx.db.get(head.snapshotId);
  if (!snapshot || snapshot.status !== "ready")
    throw new ConvexError({
      code: "BOARD_UNAVAILABLE",
      message: "The current board is unavailable.",
    });
  return snapshot;
}
