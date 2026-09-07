import { ConvexError, v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { draftState } from "./validators";
import { currentSnapshot, jsonBytes } from "./boardStore";
import { DraftValidationError, validate } from "../src/lib/draft";
import type { BoardPlayer, SavedDraft } from "../src/lib/board-types";

async function secretHash(secret: string): Promise<string> {
  // A 32-byte random capability, not a user-chosen password or a browser ID.
  if (!/^[0-9a-f]{64}$/.test(secret))
    throw new ConvexError({
      code: "INVALID_SECRET",
      message: "A 256-bit lowercase hex capability is required.",
    });
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(secret),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}
function boardChanged(): never {
  throw new ConvexError({
    code: "BOARD_CHANGED",
    message:
      "The board snapshot changed. Start a new draft with a new capability; existing picks have not been overwritten.",
  });
}

/** There is intentionally no list, lookup-by-id, or public draft administration API. */
export const get = query({
  args: { secret: v.string() },
  returns: v.union(
    v.object({ state: draftState, revision: v.number() }),
    v.null(),
  ),
  handler: async (ctx, { secret }): Promise<SavedDraft | null> => {
    const hash = await secretHash(secret);
    const draft = await ctx.db
      .query("drafts")
      .withIndex("by_secret_hash", (q) => q.eq("secretHash", hash))
      .unique();
    if (!draft) return null;
    const snapshot = await currentSnapshot(ctx);
    if (!snapshot || draft.snapshotId !== snapshot._id) boardChanged();
    return { state: draft.state, revision: draft.revision };
  },
});

/** expectedRevision=0 creates a draft; successful saves return the incremented revision. */
export const save = mutation({
  args: { secret: v.string(), state: draftState, expectedRevision: v.number() },
  returns: v.number(),
  handler: async (ctx, { secret, state, expectedRevision }) => {
    const hash = await secretHash(secret);
    if (
      !Number.isSafeInteger(expectedRevision) ||
      expectedRevision < 0 ||
      expectedRevision >= Number.MAX_SAFE_INTEGER
    ) {
      throw new ConvexError({
        code: "INVALID_REVISION",
        message: "Expected revision must be a nonnegative safe integer.",
      });
    }
    const existing = await ctx.db
      .query("drafts")
      .withIndex("by_secret_hash", (q) => q.eq("secretHash", hash))
      .unique();
    const snapshot = await currentSnapshot(ctx);
    if (!snapshot)
      throw new ConvexError({
        code: "BOARD_UNAVAILABLE",
        message: "Import a board before saving a draft.",
      });
    if (existing && existing.snapshotId !== snapshot._id) boardChanged();
    if ((existing?.revision ?? 0) !== expectedRevision) {
      throw new ConvexError({
        code: "REVISION_CONFLICT",
        message: "Another tab saved this draft. Reload before saving again.",
        revision: existing?.revision ?? 0,
      });
    }
    // Check bounds before doing per-pick indexed lookups. Never read the entire player table.
    if (
      state.picks.length >
        snapshot.metadata.league.teams * snapshot.metadata.league.rounds ||
      jsonBytes(state) > 256 * 1024
    ) {
      throw new ConvexError({
        code: "INVALID_STATE",
        message: "Draft exceeds the allowed size.",
      });
    }
    const players: BoardPlayer[] = [];
    for (const id of new Set(state.picks.map((p) => p.id))) {
      const row = await ctx.db
        .query("boardPlayers")
        .withIndex("by_snapshot_player", (q) =>
          q.eq("snapshotId", snapshot._id).eq("playerId", id),
        )
        .unique();
      if (row) players.push(row.player);
    }
    let checked;
    try {
      checked = validate(state, {
        ...snapshot.metadata,
        players,
        snapshotId: snapshot._id,
      });
    } catch (error) {
      if (error instanceof DraftValidationError)
        throw new ConvexError({ code: error.code, message: error.message });
      throw error;
    }
    const revision = expectedRevision + 1;
    if (existing)
      await ctx.db.patch(existing._id, { state: checked, revision });
    else
      await ctx.db.insert("drafts", {
        secretHash: hash,
        snapshotId: snapshot._id,
        state: checked,
        revision,
      });
    return revision;
  },
});
