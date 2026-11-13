/// <reference types="vite/client" />
import { expect, test } from "vitest";
import schema from "./schema";

// Enumerate authored source paths without importing actions or generated modules.
// Convex 1.49's bundler skips _generated, tests/specs, and declarations. Its
// module-path schema imposes no 64-character limit (unlike index descriptors).
const modules = import.meta.glob([
  "./**/*.{js,mjs,cjs,ts,tsx,mts,cts,jsx}",
  "!./_generated/**",
  "!./**/*.test.*",
  "!./**/*.spec.*",
  "!./**/*.d.{ts,mts,cts}",
]);

const indexKinds = [
  "indexes",
  "stagedDbIndexes",
  "searchIndexes",
  "stagedSearchIndexes",
  "vectorIndexes",
  "stagedVectorIndexes",
] as const;

type ExportedTable = Record<
  (typeof indexKinds)[number],
  { indexDescriptor: string }[]
>;

test("backend module path components use Convex-compatible characters", () => {
  const paths = Object.keys(modules);
  expect(paths.length).toBeGreaterThan(0);
  for (const path of paths) {
    // Remove only the glob's ./ prefix; validate directories as well as files.
    for (const component of path.slice(2).split("/")) {
      expect
        .soft(component, `convex/${path.slice(2)}`)
        .toMatch(/^[a-zA-Z0-9_.]+$/);
    }
  }
});

test("schema index descriptors are valid identifiers of at most 64 characters", () => {
  let indexCount = 0;
  for (const [tableName, table] of Object.entries(schema.tables)) {
    // TableDefinition.export() exists at runtime in Convex 1.49, but its
    // @internal signature is stripped from the published declaration file.
    const definition = (
      table as unknown as { export(): ExportedTable }
    ).export();
    for (const kind of indexKinds) {
      for (const { indexDescriptor } of definition[kind]) {
        indexCount++;
        const label = `${tableName}.${indexDescriptor} (${kind})`;
        expect.soft(indexDescriptor, label).toMatch(/^[a-zA-Z][a-zA-Z0-9_]*$/);
        expect.soft(indexDescriptor.length, label).toBeLessThanOrEqual(64);
        expect.soft(indexDescriptor, label).not.toBe("by_id");
        expect.soft(indexDescriptor, label).not.toBe("by_creation_time");
      }
    }
  }
  expect(indexCount).toBeGreaterThan(0);
});
