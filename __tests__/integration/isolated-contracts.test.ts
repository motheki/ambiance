import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

// mock.module is process-global in Bun, and mock.restore does not undo it.
// These child suites cannot poison real pg or next/cache imports in other tests.
for (const suite of ["motherduck-pool", "public-api"]) {
  test(`${suite}: isolated Bun contract suite`, () => {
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
        env: { ...process.env, FOOTBALL_IMPORT_ENABLED: "false" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const output =
      new TextDecoder().decode(child.stdout) +
      new TextDecoder().decode(child.stderr);
    expect(child.exitCode, output).toBe(0);
    expect(output).toMatch(/0 fail/);
  }, 30_000);
}
