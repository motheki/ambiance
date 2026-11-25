/** One-off rewrites of stored documents into their packed form. Each runs in
 * bounded transactions that reschedule themselves until the table is done, is
 * safe to run again, and leaves every document readable throughout: readers
 * accept both forms (./box, ../insights/store).
 *
 *   npx convex run cfb/migrate:packBoxes
 *   npx convex run cfb/migrate:packInsights
 *   npx convex run cfb/migrate:status
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, internalQuery } from "../_generated/server";
import { packJson } from "../pack";
import type { CfbBoxSides } from "./schema";

/** A box is ~12 KB unpacked: 100 is ~1.2 MB read and ~0.25 MB written. */
const BOX_PAGE = 100;
const INSIGHT_PAGE = 50;

export const packBoxes = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())), packed: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("cfbGameBoxes")
      .paginate({ cursor: args.cursor ?? null, numItems: BOX_PAGE });
    let packed = args.packed ?? 0;
    for (const doc of page.page) {
      if (doc.packed || !doc.home || !doc.away) continue;
      await ctx.db.replace("cfbGameBoxes", doc._id, {
        generation: doc.generation,
        season: doc.season,
        gameId: doc.gameId,
        packed: packJson({ home: doc.home, away: doc.away } satisfies CfbBoxSides),
      });
      packed++;
    }
    if (page.isDone) console.log(`[migrate] packed ${packed} box scores`);
    else
      await ctx.scheduler.runAfter(0, internal.cfb.migrate.packBoxes, {
        cursor: page.continueCursor,
        packed,
      });
    return null;
  },
});

export const packInsights = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const page = await ctx.db
      .query("gameInsights")
      .paginate({ cursor: args.cursor ?? null, numItems: INSIGHT_PAGE });
    for (const doc of page.page) {
      if (doc.packed !== undefined) continue;
      await ctx.db.replace("gameInsights", doc._id, {
        league: doc.league,
        gameId: doc.gameId,
        espnId: doc.espnId,
        final: doc.final,
        fetchedAt: doc.fetchedAt,
        packed: doc.data ? packJson(doc.data) : null,
        ...(doc.refreshRequestedAt === undefined
          ? {}
          : { refreshRequestedAt: doc.refreshRequestedAt }),
      });
    }
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.cfb.migrate.packInsights, {
        cursor: page.continueCursor,
      });
    return null;
  },
});

/** How many documents of the first `limit` of each table still rest unpacked. */
export const status = internalQuery({
  args: { limit: v.optional(v.number()) },
  returns: v.object({ boxes: v.number(), insights: v.number(), scanned: v.number() }),
  handler: async (ctx, args) => {
    const limit = Math.min(Math.max(args.limit ?? 2000, 1), 4000);
    // Unpacked boxes are the oldest documents, so the table's start is where
    // any that remain are found. A box is ~12 KB: stop well inside a read.
    let boxes = 0;
    let scanned = 0;
    let bytes = 0;
    for await (const doc of ctx.db.query("cfbGameBoxes")) {
      scanned++;
      if (!doc.packed) {
        boxes++;
        bytes += 12_000;
      } else bytes += doc.packed.byteLength;
      if (scanned >= limit || bytes > 4 * 1024 * 1024) break;
    }
    const insights = (await ctx.db.query("gameInsights").take(200)).filter(
      (doc) => doc.packed === undefined,
    ).length;
    return { boxes, insights, scanned };
  },
});
