import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

const path = (name: string) => new URL(`../../${name}`, import.meta.url);
const read = (name: string) => readFileSync(path(name), "utf8");

test("the Cloudflare CLI builds, serves and deploys the site, and nothing deploys the backend", () => {
  const { scripts } = JSON.parse(read("package.json"));
  expect(scripts.dev).toBe("cf dev");
  expect(scripts.build).toBe("cf build");
  expect(scripts.deploy).toBe("cf deploy");
  expect(Object.values<string>(scripts).filter((script) => /convex deploy/.test(script))).toEqual(
    [],
  );
});

test("one Worker config describes the deployment", () => {
  expect(existsSync(path("cloudflare.config.ts"))).toBe(true);
  for (const other of ["wrangler.toml", "wrangler.json", "wrangler.jsonc", "vercel.json"])
    expect(existsSync(path(other))).toBe(false);
});

test("the Worker answers on the site's own domain only, and binds no cache store", () => {
  const config = read("cloudflare.config.ts");
  expect(config).toMatch(/name: "counter-culture"/);
  expect(config).toMatch(/domains: \["counter-culture\.cc"\]/);
  expect(config).toMatch(/workersDev: false/);
  expect(config).toMatch(/previewUrls: false/);
  expect(config).not.toMatch(/bindings\.(?:r2|kv|durableObject)\(/);
  expect(read("vite.config.ts")).not.toMatch(/cache:/);
});

test("the operator secret is a Worker secret, and no script loads an env file", () => {
  expect(read("cloudflare.config.ts")).toMatch(/CRON_SECRET: bindings\.secret\(\)/);
  const { scripts, dependencies, devDependencies } = JSON.parse(read("package.json"));
  const loaders = Object.keys({ ...dependencies, ...devDependencies }).filter((name) =>
    /dotenv/.test(name),
  );
  expect(loaders).toEqual([]);
  expect(Object.values<string>(scripts).filter((script) => /dotenv|\.env/.test(script))).toEqual(
    [],
  );
});
