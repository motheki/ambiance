import { bindings, defineConfig, defineWorker } from "cf/config";
import { createWorkersResponseStoreSelfContainedConfig } from "@vinext/cloudflare/cache/config";

/** Rendered pages and `"use cache"` results live in a bucket, indexed by a
 * Durable Object; both belong to this Worker and are created on deploy. */
const cache = await createWorkersResponseStoreSelfContainedConfig({
  worker: "ambiance",
  bucket: "ambiance-response-store-cache-bodies",
});

export default defineConfig({
  worker: defineWorker({
    ...cache,
    name: "ambiance",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-10",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    observability: { enabled: true },
    env: {
      ...cache.env,
      ASSETS: bindings.assets(),
      // Guards the operator routes under /api. Set on the Worker, never in a file.
      CRON_SECRET: bindings.secret(),
    },
  }),
});
