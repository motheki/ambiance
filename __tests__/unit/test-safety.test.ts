import { spawnSync } from "node:child_process";
import { expect, test } from "vite-plus/test";
import { fileURLToPath } from "node:url";
const cwd = fileURLToPath(new URL("../../", import.meta.url));

for (const key of ["NFL_LIVE_TEST", "ALLOW_DATABASE_WRITES"]) {
  test.each(["true", "1"])(`offline setup rejects inherited ${key}=%s`, (value) => {
    const child = spawnSync(process.execPath, ["__tests__/setup.ts"], {
      cwd,
      env: { PATH: process.env.PATH, NODE_ENV: "test", [key]: value },
      encoding: "utf8",
    });
    expect(child.status).not.toBe(0);
    expect(child.stderr).toContain(`${key} must be disabled`);
  });
}

test("offline setup strips Convex credentials and deployment URLs while disabling live writes", () => {
  const secrets = {
    CONVEX_DEPLOY_KEY: "synthetic-deploy-key",
    CONVEX_DEPLOYMENT: "dev:synthetic-deployment",
    CONVEX_URL: "https://synthetic.convex.cloud",
    CONVEX_SELF_HOSTED_URL: "http://localhost:3210",
    CONVEX_SELF_HOSTED_ADMIN_KEY: "synthetic-admin-key",
    NEXT_PUBLIC_CONVEX_URL: "https://synthetic.convex.cloud",
    NEXT_PUBLIC_CONVEX_SITE_URL: "https://synthetic.convex.site",
    NFLVERSE_USAGE_DEPLOY_KEY: "synthetic-usage-key",
    NFLVERSE_DAILY_POLICY: '{"enabled":true}',
    CRON_SECRET: "synthetic-cron-secret",
    VERCEL_OIDC_TOKEN: "synthetic-oidc-token",
    VERCEL_ENV: "development",
  };
  const child = spawnSync(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
        await import('./__tests__/setup.ts');
        const keys = ${JSON.stringify(Object.keys(secrets))};
        if (keys.some(key => key in process.env)) process.exit(1);
        if (process.env.NFL_LIVE_TEST !== 'false' || process.env.ALLOW_DATABASE_WRITES !== 'false') process.exit(2);
        if (process.env.TEST_UNRELATED !== 'preserved') process.exit(3);
      `,
    ],
    {
      cwd,
      env: { PATH: process.env.PATH, NODE_ENV: "test", TEST_UNRELATED: "preserved", ...secrets },
      encoding: "utf8",
    },
  );
  expect(child.status, child.stderr).toBe(0);
});
