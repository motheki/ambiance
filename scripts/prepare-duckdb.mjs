import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// Generated assets only; parent scripts should run this before dev/build and
// test builds, and ignore public/duckdb/. No downloads, tokens or vendored source.
// Keep this exact pin in sync with src/lib/nfl-wasm.ts.
const version = "1.33.1-dev110.0";
const require = createRequire(import.meta.url);
const files = ["duckdb-base.wasm", "duckdb-browser-base.worker.js"];
const source = dirname(require.resolve(`@duckdb/duckdb-wasm/dist/${files[0]}`));
const installed = JSON.parse(
  await readFile(join(source, "../package.json"), "utf8"),
);
if (installed.version !== version) {
  throw new Error(
    `DuckDB-Wasm asset/API pin is ${version}, installed ${installed.version}. Review both pins before upgrading.`,
  );
}
const target = fileURLToPath(
  new URL(`../public/duckdb/${version}/`, import.meta.url),
);
await mkdir(target, { recursive: true });
for (const file of files) {
  const destination = join(target, file);
  await copyFile(join(source, file), destination);
  console.log(
    `public/duckdb/${version}/${file}\t${(await stat(destination)).size} bytes`,
  );
}
