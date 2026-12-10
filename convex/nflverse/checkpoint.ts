import { v } from "convex/values";
import {
  env,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import * as c from "../compact";
import * as n from "../native";
import {
  assertFence,
  assertTarget,
  checkpointState,
  fence,
  sourceRevision,
  validateSourceRevision,
  sameSource,
  usableCheckpoint,
  CHECKPOINT_STORAGE_BYTES,
  CHECKPOINT_WRITE_BYTES,
  CHECKPOINT_BATCH_BYTES,
  SOURCE_VERSION,
  REFRESH_WRITER_PROTOCOL,
  type CheckpointState,
} from "./source_revision";

const pointerFor = (ctx: QueryCtx, season: number) =>
  ctx.db
    .query("footballSeasons")
    .withIndex("by_season", (q) => q.eq("season", season))
    .unique();
function stateFor(
  pointer: Doc<"footballSeasons"> | null,
  active: Doc<"footballGenerations"> | null,
): CheckpointState {
  // An older writer cannot reinterpret a newer acquisition/model checkpoint.
  if (
    pointer?.checkpoint &&
    (pointer.checkpoint.source.version > SOURCE_VERSION ||
      pointer.checkpoint.source.projectionVersion > c.PROJECTION_VERSION)
  )
    throw new Error("UNSUPPORTED_NEWER_CHECKPOINT");
  return {
    active: pointer?.active ?? null,
    revision: pointer?.checkpointRevision ?? 0,
    fingerprint: active?.sourceFingerprint ?? null,
    pending: pointer?.pending ?? null,
    checkpoint: pointer?.checkpoint ?? null,
    estimate: active?.estimate ?? null,
  };
}
async function readState(ctx: QueryCtx, season: number): Promise<CheckpointState> {
  // Exactly two bounded control documents; no inventory or global ledger scan.
  const pointer = await pointerFor(ctx, season);
  const active = pointer?.active ? await ctx.db.get(pointer.active) : null;
  return stateFor(pointer, active);
}
export const read = internalQuery({
  args: { season: v.number() },
  returns: checkpointState,
  handler: (ctx, { season }): Promise<CheckpointState> => readState(ctx, season),
});
export const controlStatus = internalQuery({
  args: { season: v.number() },
  returns: v.object({
    active: v.union(v.id("footballGenerations"), v.null()),
    fingerprint: v.union(v.string(), v.null()),
    storedBytes: v.number(),
    globalBytes: v.number(),
  }),
  handler: async (
    ctx,
    { season },
  ): Promise<{
    active: Id<"footballGenerations"> | null;
    fingerprint: string | null;
    storedBytes: number;
    globalBytes: number;
  }> => {
    const status = await ctx.runQuery(internal.nflverse.storage.status, {
      season,
    });
    return {
      active: status.active,
      fingerprint: status.fingerprint,
      storedBytes: status.storedBytes,
      globalBytes: status.globalBytes,
    };
  },
});

const publication = v.object({
  season: v.number(),
  base: v.union(v.id("footballGenerations"), v.null()),
  root: v.string(),
  fingerprint: v.string(),
  metadata: n.seasonMetadata,
  availableMetrics: v.array(v.string()),
  estimate: c.estimate,
  cursorSecret: v.string(),
});
export const begin = internalMutation({
  args: {
    deployment: v.string(),
    writerProtocol: v.literal(REFRESH_WRITER_PROTOCOL),
    publication,
    batches: v.number(),
    expected: fence,
    source: sourceRevision,
  },
  returns: v.id("footballGenerations"),
  handler: async (ctx, args): Promise<Id<"footballGenerations">> => {
    assertTarget(args.deployment, env.CONVEX_CLOUD_URL);
    const p = args.publication;
    const state = await readState(ctx, p.season);
    assertFence(state, args.expected);
    if (state.pending) throw new Error("REFRESH_BUSY");
    if (p.base !== state.active) throw new Error("STALE_BASE");
    if (!Number.isSafeInteger(args.batches) || args.batches < 1)
      throw new Error("INVALID_CHECKPOINT_BATCHES");
    const controlWrites = CHECKPOINT_WRITE_BYTES + args.batches * CHECKPOINT_BATCH_BYTES;
    if (p.estimate.writeBytes < c.CONTROL_BYTES + controlWrites)
      throw new Error("CHECKPOINT_ACCOUNTING_REQUIRED");
    validateSourceRevision(args.source);
    if (args.source.season !== p.season) throw new Error("SOURCE_REVISION_MISMATCH");
    // Pointer fencing, generation staging and source metadata commit atomically.
    const generation: Id<"footballGenerations"> = await ctx.runMutation(
      internal.nflverse.storage.begin,
      p,
    );
    const pointer = (await pointerFor(ctx, p.season))!;
    const run = (await ctx.db.get(generation))!;
    const extra =
      CHECKPOINT_STORAGE_BYTES + (pointer.checkpointBytes ? 0 : CHECKPOINT_STORAGE_BYTES);
    await ctx.db.patch(generation, {
      sourceBaseRevision: state.revision,
      sourceBatchCount: args.batches,
      pendingSource: args.source,
      controlBytes: (run.controlBytes ?? c.CONTROL_BYTES) + CHECKPOINT_STORAGE_BYTES,
      writtenBytes: (run.writtenBytes ?? c.CONTROL_BYTES) + controlWrites,
    });
    await ctx.db.patch(pointer._id, {
      checkpointBytes: CHECKPOINT_STORAGE_BYTES,
      storedBytes: (pointer.storedBytes ?? 0) + extra,
      reservedBytes: Math.max(0, (pointer.reservedBytes ?? 0) - extra),
    });
    return generation;
  },
});
/** Point a season's derived views at the snapshot that replaced the one they
 * were built from. Only when every one of them was current for `previous`:
 * anything missing or older is rebuilt instead. */
async function carryDerived(
  ctx: MutationCtx,
  season: number,
  previous: Id<"footballGenerations"> | null,
  generation: Id<"footballGenerations">,
): Promise<boolean> {
  if (!previous) return false;
  const leaders = await ctx.db
    .query("footballLeaders")
    .withIndex("by_season_and_type", (q) => q.eq("season", season))
    .take(8);
  const peers = await ctx.db
    .query("footballPeers")
    .withIndex("by_season_and_group", (q) => q.eq("season", season))
    .take(32);
  if (!leaders.length || !peers.length) return false;
  if (![...leaders, ...peers].every((doc) => doc.generation === previous)) return false;
  for (const doc of leaders) await ctx.db.patch("footballLeaders", doc._id, { generation });
  for (const doc of peers) await ctx.db.patch("footballPeers", doc._id, { generation });
  return true;
}
export const activate = internalMutation({
  args: {
    generation: v.id("footballGenerations"),
    /** False when the publication wrote nothing the derived views read. */
    derivedChanged: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, { generation, derivedChanged }): Promise<null> => {
    const run = await ctx.db.get(generation);
    if (!run) throw new Error("GENERATION_NOT_WRITABLE");
    const pointer = await pointerFor(ctx, run.season);
    if (run.state === "active" && pointer?.active === generation) return null;
    const previous = pointer?.active ?? null;
    if (
      !pointer ||
      run.sourceBaseRevision === undefined ||
      (pointer.checkpointRevision ?? 0) !== run.sourceBaseRevision
    )
      throw new Error("STALE_CHECKPOINT");
    if (run.nextBatch !== run.sourceBatchCount) throw new Error("CHECKPOINT_BATCH_COUNT_MISMATCH");
    if (!run.pendingSource) throw new Error("SOURCE_REVISION_REQUIRED");
    validateSourceRevision(run.pendingSource);
    await ctx.runMutation(internal.nflverse.storage.activate, { generation });
    await ctx.db.patch(generation, { pendingSource: undefined });
    await ctx.db.patch(pointer._id, {
      checkpointRevision: run.sourceBaseRevision + 1,
      checkpoint: {
        generation,
        fingerprint: run.sourceFingerprint!,
        source: run.pendingSource,
      },
    });
    // Derived, rebuildable views follow the publication. The typeahead sync
    // reads the player directory and writes only what changed. Leaders and
    // peers decode every player's totals, so a publication that changed none of
    // their inputs (a final score) carries them over instead of rebuilding.
    await ctx.scheduler.runAfter(0, internal.search.sync.syncSeason, {
      league: "nfl",
      season: run.season,
    });
    if (derivedChanged !== false || !(await carryDerived(ctx, run.season, previous, generation)))
      await ctx.scheduler.runAfter(0, internal.nflverse.derived.buildSeason, {
        season: run.season,
      });
    // Profile rows hold scores and schedules too, so every publication
    // rebuilds them; the build writes only the rows that changed.
    await ctx.scheduler.runAfter(0, internal.nflverse.profiles.buildSeason, {
      season: run.season,
    });
    return null;
  },
});

/** Bootstrap or an upstream rewrite with identical semantic content only changes
 * the source checkpoint. Existing generations, receipts and payloads stay intact. */
export const acknowledge = internalMutation({
  args: {
    deployment: v.string(),
    writerProtocol: v.literal(REFRESH_WRITER_PROTOCOL),
    expected: fence,
    source: sourceRevision,
    plan: c.refreshResult,
  },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    assertTarget(args.deployment, env.CONVEX_CLOUD_URL);
    validateSourceRevision(args.source);
    const season = args.source.season;
    const pointer = await pointerFor(ctx, season);
    const active = pointer?.active ? await ctx.db.get(pointer.active) : null;
    const state = stateFor(pointer, active);
    assertFence(state, args.expected);
    if (!state.active || !pointer || state.pending) throw new Error("REFRESH_BUSY");
    if (active?.state !== "active" || !active.root || !active.sourceFingerprint)
      throw new Error("UNSUPPORTED_LEGACY_SNAPSHOT");
    if (
      args.plan.season !== season ||
      args.plan.outcome !== "noop" ||
      args.plan.fingerprint !== state.fingerprint ||
      args.plan.generation !== state.active ||
      args.plan.estimate.writeBytes !== 0 ||
      args.plan.estimate.changedObjects !== 0 ||
      args.plan.estimate.removedObjects !== 0 ||
      args.plan.playDetailRetained !== c.retainPlays(season, args.source.retention)
    )
      throw new Error("INVALID_CHECKPOINT_PLAN");
    if (sameSource(usableCheckpoint(state), args.source)) return null;
    const fields = {
      checkpoint: {
        generation: state.active,
        fingerprint: state.fingerprint!,
        source: args.source,
      },
      checkpointRevision: state.revision + 1,
      checkpointBytes: CHECKPOINT_STORAGE_BYTES,
      storedBytes:
        (pointer.storedBytes ?? 0) + (pointer.checkpointBytes ? 0 : CHECKPOINT_STORAGE_BYTES),
    };
    if (c.estimatedBytes({ ...pointer, ...fields }) > CHECKPOINT_STORAGE_BYTES)
      throw new Error("CHECKPOINT_CONTROL_WRITE_LIMIT");
    await ctx.db.patch(pointer._id, fields);
    return null;
  },
});
