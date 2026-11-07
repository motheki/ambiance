/** Default tests are offline and cannot opt into a live write via inherited env. */
const unsafe = [
  "FOOTBALL_IMPORT_ENABLED",
  "NFL_LIVE_TEST",
  "ALLOW_DATABASE_WRITES",
];
for (const key of unsafe) {
  if (["1", "true"].includes(process.env[key] ?? "")) {
    throw new Error(`${key} must be disabled for the offline test suite.`);
  }
}
// Bun/dotenvx may load .env.local. Never hand real credentials to a unit test.
for (const key of Object.keys(process.env)) {
  if (
    /^(?:CONVEX_|NEXT_PUBLIC_CONVEX_URL$|AMBIANCE_MOTHERDUCK_|MOTHERDUCK_|PG|DATABASE_URL$|CRON_SECRET$|DOTENV_PRIVATE_KEY)/.test(
      key,
    )
  ) {
    delete process.env[key];
  }
}
process.env.FOOTBALL_IMPORT_ENABLED = "false";
delete process.env.FOOTBALL_CONFIRM_DATABASE;
