/** Explicit, resumable operator import. Uploads are private; publication is one atomic mutation. */
import { readFile, open, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { createGunzip } from "node:zlib";
import { resolve } from "node:path";
import type { FunctionArgs } from "convex/server";
import type { Id } from "../../convex/_generated/dataModel";
import { internal } from "../../convex/_generated/api";
import { adminClient } from "./client";

const [directory, deployment, confirmation, archivePath] =
  process.argv.slice(2);
if (!directory || !deployment || confirmation !== `--confirm=${deployment}`)
  throw new Error(
    "Usage: load.ts <export-directory> <deployment> --confirm=<deployment> [source.duckdb.gz]",
  );
const manifest = JSON.parse(
  await readFile(resolve(directory, "manifest.json"), "utf8"),
);
if (manifest.format !== 1) throw new Error("Unsupported export format");
if (archivePath) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archivePath).pipe(createGunzip()))
    hash.update(chunk);
  if (hash.digest("hex") !== manifest.snapshotSha256)
    throw new Error("Archive does not match the source snapshot");
}
const { client, type } = await adminClient(deployment);
console.log(
  `target: ${type} (${deployment}); importing ${manifest.publication}`,
);
type Put = FunctionArgs<typeof internal.migration.put>;
const prior = new Map<string, Map<number, { sha256: string; count: number }>>();
for (const table of ["views", "names", "aliases"] as const)
  prior.set(
    table,
    new Map(
      (
        await client.query(internal.migration.progress, {
          publication: manifest.publication,
          table,
        })
      ).map((b) => [b.batch, b]),
    ),
  );
let batchIndex = 0,
  table: "views" | "names" | "aliases" = "views",
  items: Record<string, unknown>[] = [],
  bytes = 0,
  rawBytes = 0,
  total = 0;
const indexes = { views: 0, names: 0, aliases: 0 };
const pending: Promise<number>[] = [];
let nextWriteAt = 0;
async function submit(args: Put, estimatedBytes: number) {
  const delay = Math.max(0, nextWriteAt - Date.now());
  nextWriteAt =
    Math.max(nextWriteAt, Date.now()) +
    Math.ceil((estimatedBytes / 1_500_000) * 1000);
  if (delay) await new Promise((r) => setTimeout(r, delay));
  for (let attempt = 0; ; attempt++) {
    try {
      return await client.mutation(internal.migration.put, args, {
        skipQueue: true,
      });
    } catch (error) {
      if (
        attempt >= 5 ||
        !(error instanceof Error) ||
        !/(TooManyWrites|fetch failed|502|503|504)/.test(error.message)
      )
        throw error;
      await new Promise((r) =>
        setTimeout(r, 1000 * 2 ** attempt + Math.random() * 500),
      );
    }
  }
}
async function flush() {
  if (!items.length) return;
  batchIndex = indexes[table]++;
  const sha256 = createHash("sha256")
    .update(JSON.stringify(items))
    .digest("hex");
  const old = prior.get(table)?.get(batchIndex);
  if (old) {
    if (old.sha256 !== sha256 || old.count !== items.length)
      throw new Error("Export differs from previously imported batch");
  } else {
    const converted = items.map((row) =>
      table === "views"
        ? {
            ...row,
            data: Uint8Array.from(Buffer.from(row.data as string, "base64"))
              .buffer,
          }
        : row,
    );
    pending.push(
      submit(
        {
          publication: manifest.publication,
          batch: batchIndex,
          sha256,
          rows: { table, items: converted },
        } as Put,
        bytes + items.length * 800,
      ),
    );
    if (pending.length >= 8) await Promise.all(pending.splice(0));
  }
  total += items.length;
  if (batchIndex % 100 === 0)
    console.log(`${table}: batch ${batchIndex}, ${total} records verified`);
  items = [];
  bytes = 0;
  rawBytes = 0;
}
// Group by destination to avoid one-row batches when source records interleave.
// Existing receipt counts preserve the exact boundaries of earlier resumable runs.
for (const target of ["views", "names", "aliases"] as const) {
  table = target;
  for await (const line of createInterface({
    input: createReadStream(resolve(directory, "records.jsonl")),
    crlfDelay: Infinity,
  })) {
    const row = JSON.parse(line);
    if (!["views", "names", "aliases"].includes(row.table))
      throw new Error("Unknown import table");
    if (row.table !== table) continue;
    delete row.table;
    const size =
      table === "views"
        ? Buffer.byteLength(row.data, "base64")
        : Buffer.byteLength(line);
    const recorded = prior.get(table)?.get(indexes[table]);
    const legacyGap =
      !recorded && prior.get(table)?.get(indexes[table] + 1)?.count === 1;
    const limit = recorded?.count ?? (legacyGap ? 1 : 100);
    if (
      items.length &&
      (items.length >= limit ||
        (!recorded &&
          !legacyGap &&
          (bytes + size > 2 * 1024 * 1024 ||
            rawBytes + (row.rawBytes ?? 0) > 8 * 1024 * 1024)))
    )
      await flush();
    items.push(row);
    bytes += size;
    rawBytes += row.rawBytes ?? 0;
  }
  await flush();
  await Promise.all(pending.splice(0));
}
await Promise.all(pending);
if (total !== manifest.records) throw new Error("Record count mismatch");
let archiveParts = 0;
if (archivePath) {
  const existing = new Map(
    (
      await client.query(internal.migration.archives, {
        publication: manifest.publication,
      })
    ).map((p) => [p.part, p]),
  );
  const file = await open(archivePath, "r");
  const size = (await stat(archivePath)).size;
  const chunkSize = 8 * 1024 * 1024;
  try {
    for (let offset = 0; offset < size; offset += chunkSize) {
      const buffer = Buffer.alloc(Math.min(chunkSize, size - offset));
      const { bytesRead } = await file.read(buffer, 0, buffer.length, offset);
      if (bytesRead !== buffer.length) throw new Error("Truncated archive");
      const sha256 = createHash("sha256").update(buffer).digest("base64");
      const old = existing.get(archiveParts);
      if (old) {
        if (old.sha256 !== sha256 || old.bytes !== bytesRead)
          throw new Error("Archive changed");
      } else {
        const url = await client.mutation(internal.migration.uploadUrl, {});
        const response = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: buffer,
        });
        if (!response.ok)
          throw new Error(`Archive upload failed (${response.status})`);
        const { storageId } = await response.json();
        await client.mutation(internal.migration.archive, {
          publication: manifest.publication,
          part: archiveParts,
          storageId: storageId as Id<"_storage">,
          sha256,
          bytes: bytesRead,
        });
      }
      archiveParts++;
      if (archiveParts % 10 === 0)
        console.log(`Verified archive parts: ${archiveParts}`);
    }
  } finally {
    await file.close();
  }
}
await client.mutation(internal.migration.publish, {
  publication: manifest.publication,
  sources: manifest.sources,
  updatedAt: manifest.updatedAt,
  snapshotSha256: manifest.snapshotSha256,
  expected: manifest.counts,
  sourceCounts: manifest.sourceCounts,
  archiveParts,
});
console.log(
  `Published ${manifest.publication}: ${total} records and ${archiveParts} private archive parts`,
);
