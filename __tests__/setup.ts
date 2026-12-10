import "./next-shims";

/** Default tests are offline and cannot opt into live writes via inherited env. */
for (const key of ["NFL_LIVE_TEST", "ALLOW_DATABASE_WRITES"]) {
  if (["1", "true"].includes(process.env[key] ?? "")) {
    throw new Error(`${key} must be disabled for the offline test suite.`);
  }
  process.env[key] = "false";
}
// Bun loads .env.local, and a shell may carry settings pulled from the host. Never
// hand real credentials or deployments to a test.
for (const key of Object.keys(process.env)) {
  if (
    /^(?:CONVEX_|NEXT_PUBLIC_CONVEX_|NFLVERSE_USAGE_DEPLOY_KEY$|NFLVERSE_DAILY_POLICY$|CRON_SECRET$|VERCEL_)/.test(
      key,
    )
  ) {
    delete process.env[key];
  }
}
