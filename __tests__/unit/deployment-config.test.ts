import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const config = (path: string) =>
  JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));

test("Vercel builds only the frontend without deploying or overriding the Convex target", () => {
  expect(config("vercel.json").buildCommand).toBe("bun run build");
  expect(config("package.json").scripts.build).toBe("next build");
});

test("settings come from the host's environment, not from an env-file loader", () => {
  const { scripts, dependencies, devDependencies } = config("package.json");
  // The host injects settings into its own builds; only local development asks for them.
  expect(scripts.dev).toBe("vercel env run -- next dev");
  expect(scripts.start).toBe("next start");
  const loaders = Object.keys({ ...dependencies, ...devDependencies }).filter((name) =>
    /dotenv/.test(name),
  );
  expect(loaders).toEqual([]);
  expect(Object.values<string>(scripts).filter((script) => /dotenv|\.env/.test(script))).toEqual(
    [],
  );
});
