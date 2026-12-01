/** The fast path for game insights. Pages read what is stored with a query,
 * which answers in milliseconds, and only fall back to the `insights/fetch`
 * action (a Node runtime that takes seconds to start when idle) for a game that
 * has never been read. A stale document is still shown while a background read
 * replaces it. */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { mutation, query } from "../_generated/server";
import { insight, insightTtl, league } from "./model";
import { insightData, insightFinal, storedInsight } from "./store";

/** How long a queued refresh holds off another; longer than the read's timeout. */
export const REFRESH_PENDING_MS = 2 * 60_000;

const stored = v.object({
  final: v.boolean(),
  fetchedAt: v.number(),
  data: v.union(insight, v.null()),
});

/** Whether the game has finished and what is stored for it; null when the game
 * is not published here. Freshness is the caller's to judge (`insightTtl`). */
export const game = query({
  args: { league, id: v.string() },
  returns: v.union(v.object({ final: v.boolean(), stored: v.union(stored, v.null()) }), v.null()),
  handler: async (ctx, args) => {
    const final = await insightFinal(ctx, args.league, args.id);
    if (final === null) return null;
    const doc = await storedInsight(ctx, args.league, args.id);
    return {
      final,
      stored: doc && {
        final: doc.final,
        fetchedAt: doc.fetchedAt,
        data: insightData(doc),
      },
    };
  },
});

/** Queue a background read of a stored game that has gone stale. A no-op when
 * it is fresh, never read, or already queued, so page traffic queues at most
 * one upstream read per game per freshness window. */
export const refresh = mutation({
  args: { league, id: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const final = await insightFinal(ctx, args.league, args.id);
    if (final === null) return null;
    const doc = await storedInsight(ctx, args.league, args.id);
    if (!doc) return null;
    const now = Date.now();
    const fresh =
      doc.final === final && now - doc.fetchedAt < insightTtl(doc.final, doc.packed !== null);
    const queued =
      doc.refreshRequestedAt !== undefined && now - doc.refreshRequestedAt < REFRESH_PENDING_MS;
    if (fresh || queued) return null;
    await ctx.db.patch("gameInsights", doc._id, { refreshRequestedAt: now });
    await ctx.scheduler.runAfter(0, internal.insights.fetch.refresh, args);
    return null;
  },
});
