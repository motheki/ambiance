import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import schema from "../schema";
import * as n from "../native";
import * as c from "../compact";
import { storedContentObject, unpackStoredContent } from "../content_codec";
import { publishedSeasons } from "../read";

const token = { generation: v.id("footballGenerations") };

async function scheduleCleanup(ctx: MutationCtx, generation: Id<"footballGenerations">, delay = 0) {
  const run = await ctx.db.get(generation);
  if (!run || run.cleanupJob) return;
  const cleanupJob = await ctx.scheduler.runAfter(delay, internal.nflverse.storage.cleanup, {
    generation,
  });
  await ctx.db.patch(generation, { cleanupJob });
}

async function consumeJob(ctx: MutationCtx, id: Id<"_scheduled_functions">) {
  if ((await ctx.meta.getRequestMetadata()).scheduledFunctionId === id) return;
  // One exact system-document read, never a scheduler scan. Completed/failed
  // jobs are drained too; canceling those throws and would prevent repair.
  const job = await ctx.db.system.get(id);
  if (job?.state.kind === "pending") await ctx.scheduler.cancel(id);
  else if (!job || job.state.kind === "inProgress")
    throw new Error("CLEANUP_JOB_DRAINAGE_UNPROVEN");
}

async function finishWatchdog(ctx: MutationCtx, run: Doc<"footballGenerations">) {
  if (!run.watchdogJob) return;
  // Scheduled mutations and cancellation serialize atomically. A manual terminal
  // transition cancels the pending watchdog; its own execution just consumes it.
  // Do not leave a duplicate watchdog scheduled after terminal cleanup.
  await consumeJob(ctx, run.watchdogJob);
  await ctx.db.patch(run._id, { watchdogJob: undefined });
}

function finishCleanup(run: Doc<"footballGenerations">) {
  if (run.watchdogJob) throw new Error("CLEANUP_WATCHDOG_OUTSTANDING");
  // Historical ledger IDs/counters are receipts only; GC never reads or writes
  // the retired financial ledger. Preserve them for legacy metadata inspection.
}

/** Record a season's new active snapshot in the catalog, in the transaction
 * that flips it. The first publication builds the catalog from every season's
 * control document; later ones touch only the catalog. */
async function catalogSeason(ctx: MutationCtx, season: number, active: Id<"footballGenerations">) {
  const catalog = await ctx.db.query("footballCatalog").first();
  if (!catalog) {
    // The pointer was patched just above, so the scan already includes it.
    await ctx.db.insert("footballCatalog", {
      seasons: await publishedSeasons(ctx),
    });
    return;
  }
  const seasons = catalog.seasons.filter((row) => row.season !== season);
  seasons.push({ season, active });
  seasons.sort((a, b) => b.season - a.season);
  await ctx.db.patch("footballCatalog", catalog._id, { seasons });
}
/** Build the catalog from the control documents: once for a deployment that
 * published before the catalog existed, and as a repair. */
export const rebuildCatalog = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const catalog = await ctx.db.query("footballCatalog").first();
    // A season still on the snapshot the catalog lists keeps its mark that its
    // profile rows are built; the control documents know nothing of it.
    const listed = new Map(catalog?.seasons.map((row) => [row.season, row]));
    const seasons = (await publishedSeasons(ctx)).map((row) => {
      const known = listed.get(row.season);
      return known?.active === row.active ? known : row;
    });
    if (catalog) await ctx.db.patch("footballCatalog", catalog._id, { seasons });
    else await ctx.db.insert("footballCatalog", { seasons });
    return seasons.length;
  },
});
const pointerFor = (ctx: QueryCtx, season: number) =>
  ctx.db
    .query("footballSeasons")
    .withIndex("by_season", (q) => q.eq("season", season))
    .unique();
export async function objectFor(
  ctx: QueryCtx,
  season: number,
  hash: string,
): Promise<(Omit<Doc<"footballContent">, "data"> & { data: c.Content }) | null> {
  const row = await ctx.db
    .query("footballContent")
    .withIndex("by_season_and_hash", (q) => q.eq("season", season).eq("hash", hash))
    .unique();
  return row ? { ...row, data: await unpackStoredContent(row.data, row) } : null;
}
async function accounting(ctx: QueryCtx) {
  const rows = await ctx.db
    .query("footballSeasons")
    .withIndex("by_season")
    // One pointer per supported NFL year (1920..2200), not a storage allowance.
    .take(282);
  if (rows.length > 281) throw new Error("INVALID_SEASON_CATALOG");
  return {
    rows,
    globalBytes: rows.reduce(
      (sum, row) => sum + (row.storedBytes ?? 0) + (row.reservedBytes ?? 0),
      0,
    ),
  };
}
export const status = internalQuery({
  args: { season: v.number() },
  returns: v.object({
    active: v.union(v.id("footballGenerations"), v.null()),
    latest: v.union(schema.doc("footballGenerations"), v.null()),
    root: v.union(v.string(), v.null()),
    fingerprint: v.union(v.string(), v.null()),
    storedBytes: v.number(),
    globalBytes: v.number(),
    pending: v.union(v.id("footballGenerations"), v.null()),
  }),
  handler: async (ctx, { season }) => {
    const pointer = await pointerFor(ctx, season);
    const active = pointer?.active ? await ctx.db.get(pointer.active) : null;
    const latest = await ctx.db
      .query("footballGenerations")
      .withIndex("by_season", (q) => q.eq("season", season))
      .order("desc")
      .first();
    return {
      active: pointer?.active ?? null,
      latest,
      root: active?.root ?? null,
      fingerprint: active?.sourceFingerprint ?? null,
      storedBytes: pointer?.storedBytes ?? 0,
      globalBytes: (await accounting(ctx)).globalBytes,
      pending: pointer?.pending ?? null,
    };
  },
});
// Bounded catalog reads expose only hashes, never all entity payloads to the action.
export const inventory = internalQuery({
  args: {
    season: v.number(),
    active: v.id("footballGenerations"),
    page: v.number(),
  },
  returns: v.object({
    entries: v.array(c.entry),
    nextPage: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    if (!Number.isInteger(args.page) || args.page < 0 || args.page >= c.SHARDS)
      throw new Error("INVALID_INVENTORY_PAGE");
    if ((await pointerFor(ctx, args.season))?.active !== args.active) throw new Error("STALE_BASE");
    const run = await ctx.db.get(args.active);
    const root = run?.root ? await objectFor(ctx, args.season, run.root) : null;
    if (root?.data.kind !== "manifest") throw new Error("UNSUPPORTED_LEGACY_SNAPSHOT");
    const entries: c.Entry[] = args.page === 0 ? [{ key: "@root", hash: root.hash }] : [];
    const end = Math.min(args.page + 8, c.SHARDS);
    for (let i = args.page; i < end; i++) {
      const hash = root.data.pages[i];
      if (!hash) continue;
      const page = await objectFor(ctx, args.season, hash);
      if (page?.data.kind !== "index") throw new Error("BROKEN_MANIFEST");
      entries.push({ key: page.key, hash }, ...page.data.entries);
    }
    return { entries, nextPage: end === c.SHARDS ? null : end };
  },
});
async function writable(ctx: MutationCtx, generation: Id<"footballGenerations">) {
  const run = await ctx.db.get(generation);
  if (!run || run.state !== "running" || !run.leaseUntil || run.leaseUntil <= Date.now())
    throw new Error("GENERATION_NOT_WRITABLE");
  const pointer = await pointerFor(ctx, run.season);
  if (pointer?.pending !== generation) throw new Error("SUPERSEDED_GENERATION");
  return { run, pointer };
}
export const begin = internalMutation({
  args: {
    season: v.number(),
    base: v.union(v.id("footballGenerations"), v.null()),
    root: v.string(),
    fingerprint: v.string(),
    metadata: n.seasonMetadata,
    availableMetrics: v.array(v.string()),
    estimate: c.estimate,
    cursorSecret: v.string(),
  },
  returns: v.id("footballGenerations"),
  handler: async (ctx, args) => {
    if (
      !Number.isInteger(args.season) ||
      args.season < 1920 ||
      args.season > new Date().getUTCFullYear() ||
      args.metadata.season !== args.season ||
      !Number.isFinite(Date.parse(args.metadata.updatedAt)) ||
      args.metadata.sources.length > 32 ||
      !args.metadata.sources.length ||
      args.metadata.sources.some(
        (s) =>
          !Number.isFinite(Date.parse(s.retrievedAt)) ||
          !Number.isSafeInteger(s.rows) ||
          s.rows < 0 ||
          !s.url.startsWith("https://"),
      ) ||
      n.bytes(args.metadata) > 32_000 ||
      args.availableMetrics.length > 256 ||
      c.estimatedBytes({
        metadata: args.metadata,
        availableMetrics: args.availableMetrics,
      }) +
        32_768 >
        c.CONTROL_BYTES ||
      ![args.root, args.fingerprint, args.cursorSecret].every((s) => /^[a-f0-9]{64}$/.test(s)) ||
      Object.values(args.estimate).some((v) => !Number.isSafeInteger(v) || v < 0) ||
      args.estimate.changedObjects < 1 ||
      args.estimate.changedObjects > args.estimate.objects ||
      args.estimate.reusedObjects !== args.estimate.objects - args.estimate.changedObjects ||
      args.estimate.writeBytes < c.CONTROL_BYTES
    )
      throw new Error("INVALID_PLAN");
    const pointer = await pointerFor(ctx, args.season);
    if (pointer?.pending) throw new Error("REFRESH_BUSY");
    if ((pointer?.active ?? null) !== args.base) throw new Error("STALE_BASE");
    const old = pointer?.active ? await ctx.db.get(pointer.active) : null;
    if (old?.sourceFingerprint === args.fingerprint) throw new Error("ALREADY_CURRENT");
    if (old?.metadata && old.metadata.updatedAt > args.metadata.updatedAt)
      throw new Error("STALE_SOURCE");
    const { globalBytes } = await accounting(ctx);
    const estimate = {
      ...args.estimate,
      seasonPeakBytes: (pointer?.storedBytes ?? 0) + args.estimate.writeBytes,
      globalPeakBytes: globalBytes + args.estimate.writeBytes,
    };
    const previous = await ctx.db
      .query("footballGenerations")
      .withIndex("by_season", (q) => q.eq("season", args.season))
      .order("desc")
      .first();
    // Integrity validation precedes even control writes. Estimates never gate
    // publication on a financial allowance or require a legacy ledger row.
    const generation = await ctx.db.insert("footballGenerations", {
      season: args.season,
      state: "running",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      metadata: args.metadata,
      expected: null,
      counts: n.emptyCounts(),
      nextBatch: 0,
      availableMetrics: args.availableMetrics,
      sourceFingerprint: args.fingerprint,
      root: args.root,
      leaseUntil: Date.now() + 15 * 60_000,
      cursorSecret: args.cursorSecret,
      estimate,
      controlBytes: c.CONTROL_BYTES,
      writtenObjects: 0,
      retiredObjects: 0,
      writtenBytes: c.CONTROL_BYTES,
    });
    if (pointer)
      await ctx.db.patch(pointer._id, {
        pending: generation,
        storedBytes: (pointer.storedBytes ?? 0) + c.CONTROL_BYTES,
        reservedBytes: estimate.writeBytes - c.CONTROL_BYTES,
      });
    else
      await ctx.db.insert("footballSeasons", {
        season: args.season,
        active: null,
        pending: generation,
        storedBytes: c.CONTROL_BYTES,
        reservedBytes: estimate.writeBytes - c.CONTROL_BYTES,
      });
    if (previous?.estimate && previous.state === "failed") await scheduleCleanup(ctx, previous._id);
    const watchdogJob = await ctx.scheduler.runAfter(15 * 60_000, internal.nflverse.storage.fail, {
      generation,
      error: "Refresh lease expired",
    });
    await ctx.db.patch(generation, { watchdogJob });
    return generation;
  },
});
export const put = internalMutation({
  args: {
    ...token,
    batch: v.number(),
    objects: v.array(c.object),
    retired: v.array(c.entry),
  },
  returns: v.number(),
  handler: async (ctx, args) => {
    const { run, pointer } = await writable(ctx, args.generation);
    if (
      !Number.isSafeInteger(args.batch) ||
      args.batch < 0 ||
      (!args.objects.length && !args.retired.length) ||
      args.retired.length > c.MAX_BATCH_OBJECTS ||
      args.objects.length > c.MAX_BATCH_OBJECTS ||
      n.bytes([args.objects, args.retired]) > c.MAX_BATCH_BYTES
    )
      throw new Error("INVALID_BATCH");
    if (args.objects.reduce((n, o) => n + c.children(o.data).length, 0) > c.MAX_BATCH_REFERENCES)
      throw new Error("BATCH_REFERENCE_LIMIT");
    if (
      args.retired.some((e) => e.key.length > 256 || !/^[a-f0-9]{64}$/.test(e.hash)) ||
      new Set(args.retired.map((e) => e.key)).size !== args.retired.length
    )
      throw new Error("INVALID_RETIREMENT_BATCH");
    const hash = await n.digest([args.objects, args.retired]);
    const previous = await ctx.db
      .query("footballBatches")
      .withIndex("by_generation_and_batch", (q) =>
        q.eq("generation", args.generation).eq("batch", args.batch),
      )
      .unique();
    if (previous) {
      if (previous.hash !== hash) throw new Error("BATCH_CHANGED");
      return previous.count;
    }
    if (args.batch !== run.nextBatch) throw new Error("BATCH_OUT_OF_ORDER");
    const keys = new Set<string>();
    const created: c.Entry[] = [];
    let stored = 0,
      written = 0;
    for (const object of args.objects) {
      if (keys.has(object.key)) throw new Error("DUPLICATE_CONTENT_KEY");
      keys.add(object.key);
      if (
        n.bytes(object) + 512 > c.MAX_DOCUMENT_BYTES ||
        object.key.length > 256 ||
        object.hash !== (await c.contentHash(object.key, object.data))
      )
        throw new Error("INVALID_CONTENT");
      const sameKey = await ctx.db
        .query("footballContent")
        .withIndex("by_generation_and_key", (q) =>
          q.eq("generation", args.generation).eq("key", object.key),
        )
        .unique();
      if (sameKey) throw new Error("DUPLICATE_CONTENT_KEY");
      // Child references are validated before insertion (topological batches).
      const refs = c.children(object.data);
      if (new Set(refs).size !== refs.length) throw new Error("DUPLICATE_REFERENCE");
      if (object.data.kind !== "index" && object.data.kind !== "manifest")
        for (const ref of refs)
          if (!(await objectFor(ctx, run.season, ref))) throw new Error("MISSING_CONTENT_CHILD");
      if (
        object.data.kind === "manifest" &&
        (object.data.pages.length !== c.SHARDS ||
          object.data.version !== c.PROJECTION_VERSION ||
          object.key !== "@root")
      )
        throw new Error("INVALID_MANIFEST");
      if (object.data.kind === "manifest") {
        for (const [bucket, hash] of object.data.pages.entries()) {
          if (hash === null) continue;
          const page = await objectFor(ctx, run.season, hash);
          if (page?.data.kind !== "index" || page.key !== `@index/${bucket}`)
            throw new Error("INVALID_MANIFEST_REFERENCE");
        }
      }
      if (object.data.kind === "index") {
        const bucket = Number(object.key.slice(7));
        const entries = object.data.entries;
        if (
          object.key !== `@index/${bucket}` ||
          !Number.isInteger(bucket) ||
          bucket < 0 ||
          bucket >= c.SHARDS ||
          entries.some((e) => c.shard(e.key) !== bucket || e.key.startsWith("@")) ||
          new Set(entries.map((e) => e.key)).size !== entries.length
        )
          throw new Error("INVALID_INDEX_PAGE");
        for (const e of entries)
          if ((await objectFor(ctx, run.season, e.hash))?.key !== e.key)
            throw new Error("INVALID_INDEX_REFERENCE");
      }
      const storedObject = storedContentObject(object);
      const size = c.estimatedBytes(storedObject);
      written += size;
      if (!(await objectFor(ctx, run.season, object.hash))) {
        await ctx.db.insert("footballContent", {
          ...storedObject,
          season: run.season,
          generation: args.generation,
          estimatedBytes: size,
        });
        stored += size;
        created.push({ key: object.key, hash: object.hash });
      }
    }
    const writtenObjects = (run.writtenObjects ?? 0) + args.objects.length;
    const retiredObjects = (run.retiredObjects ?? 0) + args.retired.length;
    const receipt = {
      generation: args.generation,
      batch: args.batch,
      hash,
      count: args.objects.length,
      created,
      retired: args.retired,
    };
    const writtenBytes =
      (run.writtenBytes ?? c.CONTROL_BYTES) +
      written +
      c.estimatedBytes(receipt) +
      c.estimatedBytes({
        metadata: run.metadata,
        availableMetrics: run.availableMetrics,
      }) +
      c.BATCH_CONTROL_BYTES;
    if (
      !run.estimate ||
      writtenObjects > run.estimate.changedObjects ||
      retiredObjects > run.estimate.removedObjects ||
      writtenBytes > run.estimate.writeBytes
    )
      throw new Error("PLAN_EXCEEDED");
    if (n.bytes(receipt) + 512 > c.MAX_DOCUMENT_BYTES) throw new Error("JOURNAL_TOO_LARGE");
    await ctx.db.insert("footballBatches", receipt);
    stored += c.estimatedBytes(receipt);
    await ctx.db.patch(args.generation, {
      nextBatch: run.nextBatch + 1,
      writtenObjects,
      retiredObjects,
      writtenBytes,
    });
    await ctx.db.patch(pointer._id, {
      storedBytes: (pointer.storedBytes ?? 0) + stored,
      reservedBytes: Math.max(0, (pointer.reservedBytes ?? 0) - stored),
    });
    return args.objects.length;
  },
});
export const activate = internalMutation({
  args: token,
  returns: v.null(),
  handler: async (ctx, { generation }) => {
    if ((await ctx.db.get(generation))?.state === "active") return null;
    const { run, pointer } = await writable(ctx, generation);
    const root = run.root ? await objectFor(ctx, run.season, run.root) : null;
    if (
      !run.estimate ||
      run.writtenObjects !== run.estimate.changedObjects ||
      run.retiredObjects !== run.estimate.removedObjects ||
      root?.data.kind !== "manifest"
    )
      throw new Error("INCOMPLETE_GENERATION");
    await finishWatchdog(ctx, run);
    if (pointer.active) {
      await ctx.db.patch(pointer.active, { state: "retired" });
      await scheduleCleanup(ctx, pointer.active);
    }
    await ctx.db.patch(generation, {
      state: "active",
      finishedAt: new Date().toISOString(),
    });
    await ctx.db.patch(pointer._id, {
      active: generation,
      pending: null,
      reservedBytes: 0,
    });
    await catalogSeason(ctx, run.season, generation);
    await scheduleCleanup(ctx, generation);
    return null;
  },
});
export const fail = internalMutation({
  args: { ...token, error: v.string() },
  returns: v.null(),
  handler: async (ctx, { generation, error }) => {
    const run = await ctx.db.get(generation);
    if (!run || run.state !== "running") return null;
    await finishWatchdog(ctx, run);
    await ctx.db.patch(generation, {
      state: "failed",
      error: error.slice(0, 1000),
      finishedAt: new Date().toISOString(),
    });
    const pointer = await pointerFor(ctx, run.season);
    if (pointer?.pending === generation)
      await ctx.db.patch(pointer._id, { pending: null, reservedBytes: 0 });
    await scheduleCleanup(ctx, generation);
    return null;
  },
});
/** Each batch journals only changed hashes. Cleanup never scans a season, never
 * rewrites shared entities, and checks CURRENT visibility before deleting. A
 * pending lease fences all GC until publication/failure; retries resume by key. */
export const cleanup = internalMutation({
  args: token,
  returns: v.boolean(),
  handler: async (ctx, { generation }) => {
    const run = await ctx.db.get(generation);
    if (!run) return true;
    // Proven native receipts are historical metadata, not compact GC plans.
    // Retain their counts and accounted bytes even after a newer publication.
    if (run.inertReceipt || (!run.estimate && !run.root)) return true;
    // Direct operator/test drains consume the queued job too, so completion never
    // leaves a delayed duplicate behind. Scheduled chains have one job per run.
    if (run.cleanupJob) {
      await consumeJob(ctx, run.cleanupJob);
      await ctx.db.patch(generation, { cleanupJob: undefined });
    }
    const pointer = await pointerFor(ctx, run.season);
    async function removeControl() {
      await ctx.db.delete(generation);
      if (pointer && run?.controlBytes)
        await ctx.db.patch(pointer._id, {
          storedBytes: Math.max(0, (pointer.storedBytes ?? 0) - run.controlBytes),
        });
    }
    if (run.gcDone) {
      finishCleanup(run);
      const latest =
        run.state === "failed"
          ? await ctx.db
              .query("footballGenerations")
              .withIndex("by_season", (q) => q.eq("season", run.season))
              .order("desc")
              .first()
          : null;
      if (run.state === "retired" || (run.state === "failed" && latest?._id !== generation))
        await removeControl();
      return true;
    }
    if (run.state === "running" || pointer?.pending === generation)
      throw new Error("CANNOT_CLEAN_PENDING_GENERATION");
    if (pointer?.pending) {
      await scheduleCleanup(ctx, generation, 60_000);
      return false;
    }
    const active = pointer?.active ? await ctx.db.get(pointer.active) : null;
    const root = active?.root ? await objectFor(ctx, run.season, active.root) : null;
    if (active && root?.data.kind !== "manifest") throw new Error("UNSUPPORTED_LEGACY_SNAPSHOT");
    const pages = new Map<number, c.Entry[]>();
    async function live(key: string, hash: string) {
      if (root?.data.kind !== "manifest") return false;
      if (key === "@root") return root.hash === hash;
      if (key.startsWith("@index/")) return root.data.pages[Number(key.slice(7))] === hash;
      const bucket = c.shard(key);
      if (!pages.has(bucket)) {
        const h = root.data.pages[bucket];
        const page = h ? await objectFor(ctx, run!.season, h) : null;
        if (h && page?.data.kind !== "index") throw new Error("BROKEN_MANIFEST");
        pages.set(bucket, page?.data.kind === "index" ? page.data.entries : []);
      }
      return pages.get(bucket)!.some((e) => e.key === key && e.hash === hash);
    }
    const batch = await ctx.db
      .query("footballBatches")
      .withIndex("by_generation_and_batch", (q) => q.eq("generation", generation))
      .first();
    if (!batch) {
      finishCleanup(run);
      const latest = await ctx.db
        .query("footballGenerations")
        .withIndex("by_season", (q) => q.eq("season", run.season))
        .order("desc")
        .first();
      if (run.state === "retired" || (run.state === "failed" && latest?._id !== generation))
        await removeControl();
      else await ctx.db.patch(generation, { gcDone: true });
      return true;
    }
    const candidates = run.state === "failed" ? (batch.created ?? []) : (batch.retired ?? []);
    const offset = run.gcOffset ?? 0;
    let removedBytes = 0;
    // <=16 * 60KB payload reads/deletes, plus <=16 small manifest pages.
    for (const e of candidates.slice(offset, offset + 16)) {
      if (await live(e.key, e.hash)) continue;
      const row = await objectFor(ctx, run.season, e.hash);
      if (row) {
        await ctx.db.delete(row._id);
        removedBytes += row.estimatedBytes;
      }
    }
    if (offset + 16 >= candidates.length) {
      const { _id, _creationTime, ...receipt } = batch;
      void _creationTime;
      removedBytes += c.estimatedBytes(receipt);
      await ctx.db.delete(_id);
      await ctx.db.patch(generation, { gcOffset: 0 });
    } else await ctx.db.patch(generation, { gcOffset: offset + 16 });
    if (pointer && removedBytes)
      await ctx.db.patch(pointer._id, {
        storedBytes: Math.max(64_000, (pointer.storedBytes ?? 0) - removedBytes),
      });
    await scheduleCleanup(ctx, generation);
    return false;
  },
});
