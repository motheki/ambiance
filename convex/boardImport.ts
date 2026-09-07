import { ConvexError, v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { League } from "../src/lib/model";
import { metadata, player } from "./validators";
import {
  IMPORT_BATCH_SIZE,
  MAX_BOARD_BYTES,
  MAX_METADATA_BYTES,
  MAX_PLAYER_BYTES,
  MAX_PLAYERS,
  jsonBytes,
} from "./boardStore";

function reject(message: string): never {
  throw new ConvexError({ code: "INVALID_IMPORT", message });
}
function finiteNumbers(value: unknown): void {
  if (typeof value === "number" && !Number.isFinite(value))
    reject("Board numbers must be finite.");
  if (value !== null && typeof value === "object")
    for (const item of Object.values(value)) finiteNumbers(item);
}

/** Only administrators using `convex run` can call these internal functions. */
export const begin = internalMutation({
  args: { metadata, playerCount: v.number() },
  returns: v.id("boardSnapshots"),
  handler: async (ctx, args) => {
    finiteNumbers(args.metadata);
    const league = new League(args.metadata.league);
    try {
      league.validate();
    } catch {
      reject("Invalid league settings.");
    }
    if (league.toDict().rounds !== args.metadata.league.rounds)
      reject("Round count does not match roster slots.");
    if (
      !Number.isInteger(args.metadata.season) ||
      args.metadata.season < 1900 ||
      args.metadata.season > 9999
    )
      reject("Invalid season.");
    if (
      !Number.isInteger(args.playerCount) ||
      args.playerCount < 1 ||
      args.playerCount > MAX_PLAYERS
    )
      reject(`Expected between 1 and ${MAX_PLAYERS} players.`);
    if (args.metadata.coverage.players !== args.playerCount)
      reject("Coverage player count does not match the import.");
    const bytes = jsonBytes(args.metadata);
    if (bytes > MAX_METADATA_BYTES) reject("Board metadata is too large.");
    return await ctx.db.insert("boardSnapshots", {
      metadata: args.metadata,
      status: "staging",
      playerCount: args.playerCount,
      importedCount: 0,
      importedBytes: bytes,
    });
  },
});

export const append = internalMutation({
  args: {
    snapshotId: v.id("boardSnapshots"),
    offset: v.number(),
    players: v.array(player),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    const snapshot = await ctx.db.get(args.snapshotId);
    if (!snapshot || snapshot.status !== "staging")
      reject("Import is missing or already published.");
    if (args.offset !== snapshot.importedCount)
      reject("Import offset conflict; no players were written.");
    if (
      !args.players.length ||
      args.players.length > IMPORT_BATCH_SIZE ||
      snapshot.importedCount + args.players.length > snapshot.playerCount
    )
      reject("Invalid player batch size.");
    finiteNumbers(args.players);
    let bytes = snapshot.importedBytes;
    const ids = new Set<string>();
    for (const p of args.players) {
      if (!p.id || p.id.length > 128 || ids.has(p.id))
        reject("Player IDs must be nonempty and unique.");
      ids.add(p.id);
      if (!Number.isInteger(p.rank) || p.rank < 1)
        reject("Player rank must be a positive integer.");
      const size = jsonBytes(p);
      if (size > MAX_PLAYER_BYTES) reject("Player document is too large.");
      bytes += size;
      if (bytes > MAX_BOARD_BYTES)
        reject("Board exceeds the bounded read budget.");
      const existing = await ctx.db
        .query("boardPlayers")
        .withIndex("by_snapshot_player", (q) =>
          q.eq("snapshotId", args.snapshotId).eq("playerId", p.id),
        )
        .unique();
      if (existing) reject("Duplicate player ID in snapshot.");
    }
    for (const [index, p] of args.players.entries()) {
      await ctx.db.insert("boardPlayers", {
        snapshotId: args.snapshotId,
        ordinal: args.offset + index,
        playerId: p.id,
        player: p,
      });
    }
    const importedCount = snapshot.importedCount + args.players.length;
    await ctx.db.patch(args.snapshotId, {
      importedCount,
      importedBytes: bytes,
    });
    return importedCount;
  },
});

/** Publish atomically: readers keep seeing the previous board until all batches exist. */
export const publish = internalMutation({
  args: { snapshotId: v.id("boardSnapshots") },
  returns: v.null(),
  handler: async (ctx, { snapshotId }) => {
    const snapshot = await ctx.db.get(snapshotId);
    if (!snapshot || snapshot.status !== "staging")
      reject("Import is missing or already published.");
    if (snapshot.importedCount !== snapshot.playerCount)
      reject("Cannot publish an incomplete snapshot.");
    await ctx.db.patch(snapshotId, { status: "ready" });
    const head = await ctx.db
      .query("boardHeads")
      .withIndex("by_key", (q) => q.eq("key", "current"))
      .unique();
    if (head) await ctx.db.patch(head._id, { snapshotId });
    else await ctx.db.insert("boardHeads", { key: "current", snapshotId });
    return null;
  },
});
