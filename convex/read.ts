import { gunzipSync, strFromU8 } from "fflate";
import type { QueryCtx } from "./_generated/server";
import { ConvexError } from "convex/values";

export async function publication(ctx: QueryCtx) {
  const active = await ctx.db
    .query("footballPublications")
    .withIndex("by_key", (q) => q.eq("key", "active"))
    .unique();
  if (!active)
    throw new ConvexError({
      code: "NOT_CONFIGURED",
      message: "Football data has not been published.",
    });
  return active;
}
export async function view<T>(
  ctx: QueryCtx,
  publication: string,
  key: string,
  budget?: { remaining: number },
): Promise<T | null> {
  const row = await ctx.db
    .query("footballViews")
    .withIndex("by_publication_and_key", (q) =>
      q.eq("publication", publication).eq("key", key),
    )
    .unique();
  if (!row) return null;
  if (row.rawBytes > 8 * 1024 * 1024) throw new ConvexError("PROJECTION_LIMIT");
  if (budget) {
    if (row.rawBytes > budget.remaining)
      throw new ConvexError({
        code: "QUERY_TOO_BROAD",
        status: 400,
        message:
          "This historical search is too broad. Specify a season or a full name.",
      });
    budget.remaining -= row.rawBytes;
  }
  const decoded = gunzipSync(new Uint8Array(row.data));
  if (decoded.length !== row.rawBytes)
    throw new ConvexError("INVALID_PUBLICATION");
  return JSON.parse(strFromU8(decoded)) as T;
}
export async function resolveId(
  ctx: QueryCtx,
  publication: string,
  kind: "player" | "game",
  id: string,
) {
  const aliases = await ctx.db
    .query("footballAliases")
    .withIndex("by_publication_and_kind_and_alias", (q) =>
      q.eq("publication", publication).eq("kind", kind).eq("alias", id),
    )
    .take(2);
  return aliases.length === 1 ? aliases[0].target : id;
}
