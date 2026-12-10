/** On-demand career records. A player page asks for one player; the league's
 * published career page is read at most once per player and stored, so page
 * traffic never becomes upstream traffic. Only players published in this
 * deployment, with a season that holds no statistics, can be requested. */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { action } from "../_generated/server";
import { careerLines, pageIdentity, pageTables, samePlayer, slugCandidates } from "./model";

const HOST = "www.nfl.com";
const PAGE_BYTES = 2_000_000;
const TIMEOUT_MS = 8_000;

/** One career page as text. Throws for anything but a page from the league's
 * own host within the size limit: a failed read is retried on a later visit. */
async function page(slug: string) {
  const response = await fetch(`https://${HOST}/players/${slug}/stats/career`, {
    headers: { accept: "text/html" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (new URL(response.url).host !== HOST) throw new Error("CAREER_PAGE_REDIRECTED");
  if (!response.ok) throw new Error("CAREER_PAGE_UNAVAILABLE");
  const body = await response.arrayBuffer();
  if (body.byteLength > PAGE_BYTES) throw new Error("CAREER_PAGE_TOO_LARGE");
  return new TextDecoder().decode(body);
}

/** Read and store one player's career record. True when a record is stored
 * afterwards, including the record that the league's site has no page provably
 * theirs; false when nothing was read (not wanted, throttled, or failed). */
export const player = action({
  args: { id: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { id }): Promise<boolean> => {
    if (id.length > 48) return false;
    const wanted: { name: string; headshot: string } | null = await ctx.runQuery(
      internal.careers.store.target,
      { id },
    );
    if (!wanted) return false;
    try {
      for (const slug of slugCandidates(wanted.name)) {
        if (!(await ctx.runMutation(internal.careers.store.admit, {}))) return false;
        const html = await page(slug);
        const identity = pageIdentity(html);
        // The site answers an address it does not have with a blank page:
        // namesakes are numbered in order, so there is no later one either.
        if (!identity) break;
        if (!samePlayer(identity, wanted)) continue;
        const lines = careerLines(pageTables(html), new Date().getUTCFullYear());
        await ctx.runMutation(internal.careers.store.save, { playerId: id, slug, lines });
        return true;
      }
      await ctx.runMutation(internal.careers.store.save, { playerId: id, slug: null, lines: [] });
      return true;
    } catch {
      console.error("[careers] Career page read failed");
      return false;
    }
  },
});
