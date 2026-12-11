import { bindings, defineConfig, defineWorker } from "cf/config";

const SAMPLED = 0.1;

export default defineConfig({
  worker: defineWorker({
    name: "counter-culture",
    // vinext's handler, with each response marked for the cache below.
    entrypoint: "./src/worker.ts",
    compatibilityDate: "2026-12-10",
    // The zone's bot rules guard this address only, so it is the only one.
    domains: ["counter-culture.cc"],
    workersDev: false,
    previewUrls: false,
    // Cloudflare keeps the responses the Worker marks (src/lib/edge-cache.ts)
    // and answers with them before the Worker runs. It is no store to bind or
    // pay for, and each deploy starts with nothing kept.
    cache: { enabled: true },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      // The Worker answers everything but files: built ones, and the icons
      // and brand marks in public/, which need nothing from it.
      runWorkerFirst: [
        "/*",
        "!/_next/static/*",
        "!/*/_next/static/*",
        "!/brand/*",
        "!/favicon.ico",
        "!/favicon.png",
        "!/apple-touch-icon.png",
        "!/apple-touch-icon-precomposed.png",
      ],
    },
    // As set in the dashboard: a deploy stops rather than overwrite a difference.
    // One request in ten is logged and traced: every Worker on the account draws
    // on one daily Observability allowance, and a request left out costs nothing.
    observability: {
      enabled: true,
      headSamplingRate: SAMPLED,
      issues: { enabled: true },
      logs: { enabled: true, headSamplingRate: SAMPLED },
      traces: { enabled: true, headSamplingRate: SAMPLED },
    },
    env: {
      ASSETS: bindings.assets(),
      // Guards the operator routes under /api. Set on the Worker, never in a file.
      CRON_SECRET: bindings.secret(),
    },
  }),
});
