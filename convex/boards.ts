import { ConvexError, v } from "convex/values";
import { query } from "./_generated/server";
import { board } from "./validators";
import { currentSnapshot, MAX_PLAYERS } from "./boardStore";
import type { Board } from "../src/lib/board-types";

/** The public board only; no draft or capability data is reachable here. */
export const current = query({
  args: {},
  returns: v.union(board, v.null()),
  handler: async (ctx): Promise<Board | null> => {
    const snapshot = await currentSnapshot(ctx);
    if (!snapshot) return null;
    const rows = await ctx.db
      .query("boardPlayers")
      .withIndex("by_snapshot_ordinal", (q) => q.eq("snapshotId", snapshot._id))
      .take(MAX_PLAYERS + 1);
    if (rows.length !== snapshot.playerCount || rows.length > MAX_PLAYERS) {
      throw new ConvexError({
        code: "BOARD_UNAVAILABLE",
        message: "The board snapshot is incomplete.",
      });
    }
    return {
      ...snapshot.metadata,
      players: rows.map((row) => row.player),
      snapshotId: snapshot._id,
    };
  },
});
