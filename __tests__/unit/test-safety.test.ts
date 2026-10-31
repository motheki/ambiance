import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
const cwd = fileURLToPath(new URL("../../", import.meta.url));

test.each([
  "FOOTBALL_IMPORT_ENABLED",
  "NFL_LIVE_TEST",
  "ALLOW_DATABASE_WRITES",
])("offline setup rejects inherited write opt-in %s", (key) => {
  const child = Bun.spawnSync(
    [process.execPath, "--no-env-file", "run", "__tests__/setup.ts"],
    {
      cwd,
      env: { PATH: process.env.PATH, [key]: "true" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(child.exitCode).not.toBe(0);
  expect(new TextDecoder().decode(child.stderr)).toContain(
    `${key} must be disabled`,
  );
});
test("offline setup strips inherited secrets and disables writes", () => {
  const child = Bun.spawnSync(
    [
      process.execPath,
      "--no-env-file",
      "-e",
      `
    await import('./__tests__/setup.ts');
    const keys = ['AMBIANCE_MOTHERDUCK_TOKEN','PGPASSWORD','DATABASE_URL','CRON_SECRET','DOTENV_PRIVATE_KEY'];
    if (keys.some(key => process.env[key]) || process.env.FOOTBALL_IMPORT_ENABLED !== 'false') process.exit(1);
  `,
    ],
    {
      cwd,
      env: {
        PATH: process.env.PATH,
        AMBIANCE_MOTHERDUCK_TOKEN: "synthetic",
        PGPASSWORD: "synthetic",
        DATABASE_URL: "synthetic",
        CRON_SECRET: "synthetic",
        DOTENV_PRIVATE_KEY: "synthetic",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(child.exitCode, new TextDecoder().decode(child.stderr)).toBe(0);
});
