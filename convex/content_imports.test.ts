// @vitest-environment node
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

for (const path of [
  "./convex/read.ts",
  "./convex/content_codec.ts",
  "./convex/compact.ts",
  "./convex/schema.ts",
]) {
  test(`content validators initialize with ${path} imported first`, () => {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `await import(${JSON.stringify(path)}); const c = await import('./convex/compact.ts'); if (!c.storedData || c.PROJECTION_VERSION !== 3) throw Error('validator initialization');`,
      ],
      { encoding: "utf8", maxBuffer: 64 * 1024 },
    );
    expect(child.status, child.stderr).toBe(0);
  });
}
