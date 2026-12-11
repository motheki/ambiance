import site from "vinext/server/fetch-handler";
import { withEdgeCache } from "./lib/edge-cache";

/** The site, with each response marked for Cloudflare to keep or not. */
export default {
  async fetch(request, env, ctx) {
    return withEdgeCache(request, await site.fetch(request, env, ctx));
  },
} satisfies ExportedHandler<Env>;
