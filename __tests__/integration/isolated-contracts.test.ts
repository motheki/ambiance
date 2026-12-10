import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// mock.module is process-global in Bun, and mock.restore does not undo it.
// Keep the public route suite's store/cache mocks out of the other tests.
test.each(["public-api", "convex-app-adapter", "search-api", "insights-adapter", "data-cache"])(
  "%s: isolated Bun contract suite",
  (suite) => {
    const child = Bun.spawnSync(
      [
        process.execPath,
        "test",
        "--path-ignore-patterns",
        "__never_match__",
        `./__tests__/fixtures/${suite}.test.ts`,
      ],
      {
        cwd: fileURLToPath(new URL("../../", import.meta.url)),
        env: { ...process.env },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const output = new TextDecoder().decode(child.stdout) + new TextDecoder().decode(child.stderr);
    expect(child.exitCode, output).toBe(0);
    expect(output).toMatch(/0 fail/);
  },
  30_000,
);
