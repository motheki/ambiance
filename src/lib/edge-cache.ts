/**
 * Which responses Cloudflare may keep and answer with before the Worker runs
 * (`cache` in cloudflare.config.ts). A kept response costs the Worker nothing,
 * where rendering a page costs many times what the plan allows a request.
 *
 * Every page is the same for whoever asks, and its address, query string
 * included, says all that it shows, so a page rendered for one visitor can
 * answer the next. A refusal, an error or a response that sets a cookie is
 * about the request that got it and is never kept. /api responses say for
 * themselves how long they last.
 */

/** Five minutes, as long as current-season data is kept (see cache-policy.ts),
 * then ten more during which one visitor is answered with the old page while
 * Cloudflare fetches a new one. */
export const KEPT = "public, max-age=300, stale-while-revalidate=600";
/** What the browser is told for a kept page: ask each time. */
export const ASK_EACH_TIME = "public, max-age=0, must-revalidate";
/** Cloudflare reads this header in place of `Cache-Control` and does not pass it on. */
export const EDGE_HEADER = "Cloudflare-CDN-Cache-Control";

/** A page, a page that does not exist, or a redirect: the same for every request to its address. */
const SAME_FOR_ALL = new Set([200, 301, 302, 307, 308, 404]);

export function keptAtEdge(request: Request, response: Response): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const { pathname } = new URL(request.url);
  if (pathname.startsWith("/api/") || pathname.startsWith("/_next/")) return false;
  return SAME_FOR_ALL.has(response.status) && !response.headers.has("set-cookie");
}

/** `response`, marked for Cloudflare to keep when it may be. */
export function withEdgeCache(request: Request, response: Response): Response {
  if (!keptAtEdge(request, response)) return response;
  const kept = new Response(response.body, response);
  kept.headers.set(EDGE_HEADER, KEPT);
  kept.headers.set("Cache-Control", ASK_EACH_TIME);
  return kept;
}
