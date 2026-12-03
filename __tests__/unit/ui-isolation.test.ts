import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const retired = [
  "board-load-error.tsx",
  "board-primitives.tsx",
  "draft-board.tsx",
  "draft-recovery.tsx",
  "draft-room.tsx",
  "freshness.tsx",
  "methodology.tsx",
  "player-details.tsx",
  "source-audit.tsx",
  "use-dialog-focus.ts",
  "use-draft-session.ts",
];
// The module named by every `from "…"`, `import "…"` and `import("…")`. Read from
// the text rather than a syntax tree: TypeScript 7 no longer ships the compiler
// API, and a transpiler scan drops the type-only imports this must also catch.
const specifier = /(?:\bfrom\s*|\bimport\s*\(?\s*)(["'])([^"'\n]+)\1/g;
test("retired draft components stay removed, and no production module imports test fixtures", () => {
  for (const file of retired) expect(existsSync(`${root}src/components/${file}`)).toBe(false);
  expect(existsSync(`${root}src/app/ui-fixture`)).toBe(false);
  const obsolete = new Set(retired.map((file) => file.replace(/\.tsx?$/, "")));
  const violations: string[] = [];
  for (const path of new Bun.Glob("src/**/*.{ts,tsx}").scanSync({
    cwd: root,
    onlyFiles: true,
  })) {
    for (const [, , target] of readFileSync(root + path, "utf8").matchAll(specifier)) {
      if (
        target.includes("__tests__") ||
        target.includes("ui-fixture") ||
        obsolete.has(
          target
            .split("/")
            .at(-1)!
            .replace(/\.tsx?$/, ""),
        )
      )
        violations.push(`${path}: ${target}`);
    }
  }
  expect(violations).toEqual([]);
});
