import { expect, test } from "vite-plus/test";
import schema from "../../convex/schema";
import { sourcePaths } from "./modules";

// Authored source paths only: Convex's bundler skips _generated, tests/specs and
// declarations. Its module-path schema imposes no 64-character limit (unlike
// index descriptors).
const indexKinds = [
  "indexes",
  "stagedDbIndexes",
  "searchIndexes",
  "stagedSearchIndexes",
  "vectorIndexes",
  "stagedVectorIndexes",
] as const;

type ExportedTable = Record<(typeof indexKinds)[number], { indexDescriptor: string }[]>;

test("backend module path components use Convex-compatible characters", () => {
  expect(sourcePaths.length).toBeGreaterThan(0);
  // Validate directories as well as files.
  const invalid = sourcePaths.filter((path) =>
    path.split("/").some((component) => !/^[a-zA-Z0-9_.]+$/.test(component)),
  );
  expect(invalid).toEqual([]);
});

test("schema index descriptors are valid identifiers of at most 64 characters", () => {
  let indexCount = 0;
  const invalid: string[] = [];
  for (const [tableName, table] of Object.entries(schema.tables)) {
    // TableDefinition.export() exists at runtime in Convex 1.49, but its
    // @internal signature is stripped from the published declaration file.
    const definition = (table as unknown as { export(): ExportedTable }).export();
    for (const kind of indexKinds) {
      for (const { indexDescriptor } of definition[kind]) {
        indexCount++;
        const label = `${tableName}.${indexDescriptor} (${kind})`;
        if (
          !/^[a-zA-Z][a-zA-Z0-9_]*$/.test(indexDescriptor) ||
          indexDescriptor.length > 64 ||
          ["by_id", "by_creation_time"].includes(indexDescriptor)
        )
          invalid.push(label);
      }
    }
  }
  expect(invalid).toEqual([]);
  expect(indexCount).toBeGreaterThan(0);
});
