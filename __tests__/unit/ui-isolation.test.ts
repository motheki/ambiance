import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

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
test("retired draft components stay removed, and no production module imports test fixtures", () => {
  for (const file of retired)
    expect(existsSync(`${root}src/components/${file}`)).toBe(false);
  expect(existsSync(`${root}src/app/ui-fixture`)).toBe(false);
  const obsolete = new Set(retired.map((file) => file.replace(/\.tsx?$/, "")));
  const violations: string[] = [];
  for (const path of new Bun.Glob("src/**/*.{ts,tsx}").scanSync({
    cwd: root,
    onlyFiles: true,
  })) {
    const source = ts.createSourceFile(
      path,
      readFileSync(root + path, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    for (const node of source.statements) {
      if (
        (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) ||
        !node.moduleSpecifier ||
        !ts.isStringLiteral(node.moduleSpecifier)
      )
        continue;
      const target = node.moduleSpecifier.text;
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
