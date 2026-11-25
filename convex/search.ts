/** Cross-season typeahead over both leagues. See convex/search/ for the index. */
import { v } from "convex/values";
import { query } from "./_generated/server";
import { kind, league, rankCandidates, type Candidate, KEY_LENGTH } from "./search/model";
import {
  MAX_SUGGEST_LIMIT,
  MAX_SUGGEST_QUERY,
  MIN_SUGGEST_QUERY,
  normalizeSearchText,
  searchTokens,
  type SearchLeague,
} from "../src/lib/football/search";

/** Most prominent entities read per prefix key and league. */
const KEY_SCAN = 100;
/** Relevance-ordered fallback for obscure names behind a crowded prefix. */
const TEXT_SCAN = 16;

export const suggestion = v.object({
  league,
  kind,
  id: v.string(),
  name: v.string(),
  detail: v.string(),
  image: v.union(v.string(), v.null()),
  href: v.string(),
});

/** Exact, prefix and word-prefix matches across every ingested season. */
export const suggest = query({
  args: {
    q: v.string(),
    league: v.union(v.literal("all"), league),
    limit: v.optional(v.number()),
  },
  returns: v.array(suggestion),
  handler: async (ctx, args) => {
    const q = normalizeSearchText(args.q.slice(0, MAX_SUGGEST_QUERY));
    const limit = Math.min(Math.max(Math.trunc(args.limit ?? 8), 1), MAX_SUGGEST_LIMIT);
    if (q.length < MIN_SUGGEST_QUERY) return [];
    const leagues: SearchLeague[] = args.league === "all" ? ["nfl", "college"] : [args.league];
    const keys = [
      ...new Set(
        searchTokens(q)
          .filter((token) => token.length >= KEY_LENGTH)
          .slice(0, 2)
          .map((token) => token.slice(0, KEY_LENGTH)),
      ),
    ];
    const keyScans = leagues.flatMap((name) =>
      keys.map(async (key): Promise<Candidate[]> =>
        (
          await ctx.db
            .query("searchKeys")
            .withIndex("by_league_key_score", (index) => index.eq("league", name).eq("key", key))
            .order("desc")
            .take(KEY_SCAN)
        ).map((row) => ({ ...row, league: name })),
      ),
    );
    const candidates = (await Promise.all(keyScans)).flat();
    const ranked = rankCandidates(q, candidates, limit);
    // The prominence-ordered keys answer almost every query. Full-text search
    // (comparatively slow, especially on a partial last word) is consulted only
    // for a short list, or for a multi-word name with no exact hit yet, where an
    // obscure exact match may sit behind a crowded prefix.
    const words = searchTokens(q);
    const exact = ranked.some((s) => normalizeSearchText(s.name) === q);
    if (ranked.length >= limit && (exact || words.length < 2)) return ranked;
    // While the last word is still a short partial one, the keys already hold
    // every prefix match; wait for more of the name before going full-text.
    const last = words.at(-1)!;
    if (words.length > 1 && last.length < 4 && ranked.length) return ranked;
    // Full-text cost grows with how common its words are, so only one word is
    // looked up: the last (usually the surname) once typed out, else the longest.
    const text =
      last.length >= 4
        ? last
        : words.reduce((best, word) => (word.length > best.length ? word : best), "");
    if (text.length < 3) return ranked;
    const texts = await Promise.all(
      leagues.map(
        async (name): Promise<Candidate[]> =>
          await ctx.db
            .query("searchEntries")
            .withSearchIndex("search_text", (search) =>
              search.search("text", text).eq("league", name),
            )
            .take(TEXT_SCAN),
      ),
    );
    return rankCandidates(q, [...candidates, ...texts.flat()], limit);
  },
});
