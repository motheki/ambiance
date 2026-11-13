import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const config = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));

test("Vercel builds only the frontend without deploying or overriding the Convex target", () => {
  expect(config("vercel.json").buildCommand).toBe("bun run build");
  expect(config("package.json").scripts.build).toBe(
    "dotenvx run -f .env.local --ignore=MISSING_ENV_FILE -- next build",
  );
});
