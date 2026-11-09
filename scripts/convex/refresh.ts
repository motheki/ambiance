/** Heavy source extraction runs in CI; serving, search and publication run in Convex. */
import { parseArgs } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { discover } from "../nflverse/catalog";
import { connectLocal } from "../nflverse/database";
import { refresh, withStableInventory } from "../nflverse/refresh";
import { adminClient } from "./client";
import { internal } from "../../convex/_generated/api";
const { values } = parseArgs({
  options: {
    publish: { type: "boolean", default: false },
    deployment: { type: "string" },
    "confirm-deployment": { type: "string" },
    directory: { type: "string", default: "data/convex-refresh" },
  },
});
if (
  values.publish &&
  (!values.deployment || values["confirm-deployment"] !== values.deployment)
)
  throw new Error(
    "Publishing requires --deployment and matching --confirm-deployment",
  );
const inventory = await discover();
if (!values.publish) {
  console.log(JSON.stringify(inventory, null, 2));
  process.exit(0);
}
console.log(
  `target: ${values.deployment}; rebuilding locally from ${inventory.assets.length} upstream assets`,
);
const { client } = await adminClient(values.deployment!);
const previous = await client.query(internal.migration.active, {});
const directory = resolve(values.directory!);
await mkdir(directory, { recursive: true });
const snapshot = resolve(directory, "my_db.duckdb");
const db = await connectLocal(snapshot);
let receipt;
try {
  receipt = await withStableInventory(inventory, (current) =>
    refresh(db, current, true),
  );
} finally {
  db.close();
}
const receiptPath = resolve(directory, "validation.json");
await writeFile(receiptPath, JSON.stringify(receipt, null, 2));
async function run(script: string, args: string[]) {
  await new Promise<void>((ok, fail) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", `scripts/convex/${script}.ts`, ...args],
      { stdio: "inherit" },
    );
    child.once("error", fail);
    child.once("exit", (code) =>
      code === 0 ? ok() : fail(new Error(`${script} failed (${code})`)),
    );
  });
}
const exported = resolve(directory, "export");
await run("export", [snapshot, receiptPath, exported]);
await run("load", [
  exported,
  values.deployment!,
  `--confirm=${values.deployment}`,
]);
await run("verify", [snapshot, exported, values.deployment!]);

// Only reclaim the former serving publication after end-to-end parity passes.
// The current snapshot can recreate it; private source archives are never pruned.
if (
  previous &&
  previous !== (await client.query(internal.migration.active, {}))
) {
  while (
    await client.mutation(internal.migration.prune, { publication: previous })
  ) {
    /* bounded server batches */
  }
  console.log("Retired previous serving projections after verification");
}
