import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./__tests__/e2e",
  testMatch: "public-api.spec.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3108",
    trace: "retain-on-failure",
    serviceWorkers: "block",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "bun run start --port 3108 --hostname 127.0.0.1",
    env: {
      NEXT_DIST_DIR: ".next-test",
      FOOTBALL_IMPORT_ENABLED: "false",
      FOOTBALL_CONFIRM_DATABASE: "",
      CRON_SECRET: "",
    },
    url: "http://127.0.0.1:3108",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
