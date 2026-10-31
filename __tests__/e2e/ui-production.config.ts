import { defineConfig, devices } from "@playwright/test";
import { resolve, dirname, basename } from "node:path";

const root = resolve(import.meta.dirname, "../..");
const scratch = process.env.UI_SCRATCH_DIR;
const port = process.env.UI_PORT;
if (
  !scratch ||
  dirname(resolve(scratch)) !== resolve(root, ".tooling-verification") ||
  !basename(scratch).startsWith("ui-") ||
  !/^\d+$/.test(port ?? "")
) {
  throw new Error(
    "Use node __tests__/e2e/run-ui.mjs; never point this suite at a live app or warehouse.",
  );
}
export default defineConfig({
  testDir: import.meta.dirname,
  testMatch: "ui.spec.ts",
  outputDir: resolve(scratch, "artifacts"),
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 45_000,
  reporter: "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    serviceWorkers: "block",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `${JSON.stringify(process.execPath)} ${JSON.stringify(resolve(root, "node_modules/next/dist/bin/next"))} start --hostname 127.0.0.1 --port ${port}`,
    cwd: scratch,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NEXT_DIST_DIR: ".next",
      FOOTBALL_IMPORT_ENABLED: "false",
      FOOTBALL_CONFIRM_DATABASE: "",
      CRON_SECRET: "",
    },
  },
});
