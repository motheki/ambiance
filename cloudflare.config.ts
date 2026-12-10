import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "counter-culture",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-10",
    // The zone's bot rules guard this address only, so it is the only one.
    domains: ["counter-culture.cc"],
    workersDev: false,
    previewUrls: false,
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    // As set in the dashboard: a deploy stops rather than overwrite a difference.
    observability: { enabled: true, issues: { enabled: true }, traces: { enabled: true } },
    env: {
      ASSETS: bindings.assets(),
      // Guards the operator routes under /api. Set on the Worker, never in a file.
      CRON_SECRET: bindings.secret(),
    },
  }),
});
