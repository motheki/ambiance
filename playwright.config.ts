import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  use: { baseURL: "http://localhost:3108", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command:
      "EXPOSE_TESTING_API=1 NEXT_DIST_DIR=.next-test npm start -- --port 3108",
    url: "http://localhost:3108",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
