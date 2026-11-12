import { expect, test } from "bun:test";
import {
  releaseInventory,
  variant,
  assertSourceUrl,
  type Asset,
} from "../../scripts/nflverse/catalog";
import {
  groupFingerprint,
  SourceInventoryChangedError,
  withStableInventory,
  publicationFence,
  publish,
} from "../../scripts/nflverse/refresh";
import { stageSql } from "../../scripts/nflverse/model";
import type { Database } from "../../scripts/nflverse/database";

const asset: Asset = {
  id: "source",
  repository: "nflverse-data",
  family: "pbp",
  name: "play_by_play_2025.parquet",
  url: "https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_2025.parquet",
  version: "v1",
  license: { id: "CC-BY-4.0", source: "https://example.org" },
};

test("inventory prefers Parquet, records RDS-only exclusions and preserves license boundaries", () => {
  const result = releaseInventory("nflverse-data", [
    {
      tag_name: "ftn_charting",
      assets: ["a.parquet", "a.csv", "a.rds", "archive.rds"].map((name, id) => ({
        id,
        name,
        browser_download_url: `https://github.com/nflverse/nflverse-data/releases/download/ftn_charting/${name}`,
        size: 1,
        updated_at: "2026-01-01",
      })),
    },
  ]);
  expect(result.assets.map((a) => a.name)).toEqual(["a.parquet"]);
  expect(result.assets[0].license.id).toBe("CC-BY-SA-4.0");
  expect(result.excluded.find((a) => a.url.endsWith("archive.rds"))?.reason).toContain(
    "not refreshed",
  );
});
test("variants keep overlapping grains separate and fingerprints change with source versions", () => {
  expect(variant(asset)).toBe("nflverse_data__pbp__play_by_play_year");
  expect(variant({ ...asset, name: "play_by_play.parquet" })).not.toBe(variant(asset));
  expect(groupFingerprint([asset])).not.toBe(groupFingerprint([{ ...asset, version: "v2" }]));
  expect(groupFingerprint([asset, { ...asset, id: "second" }])).toBe(
    groupFingerprint([{ ...asset, id: "second" }, asset]),
  );
});
test("source URLs reject arbitrary hosts and embedded credentials", () => {
  expect(() => assertSourceUrl(asset.url)).not.toThrow();
  for (const url of [
    "file:///tmp/data",
    "https://attacker.test/data",
    "https://token@github.com/nflverse/nflverse-data/releases/download/a/b",
    "https://github.com/other/repo/data",
  ])
    expect(() => assertSourceUrl(url)).toThrow();
});
const receipt = {
  publication: "a".repeat(24),
  status: "passed" as const,
  source_retrieved_at: "2026-01-01T00:00:00Z",
  tables: [{ schema_name: "football_analytics", table_name: "players", rows: 1 }],
  raw_table_fingerprints: {},
  checks: {},
  assets: 1,
  raw_rows: 1,
};
test("publication fencing rejects concurrent publishers and stale snapshots", () => {
  expect(() =>
    publicationFence(receipt, { ...receipt, publication: "b".repeat(24) }, "2026-02-01"),
  ).toThrow("changed");
  expect(() => publicationFence(receipt, receipt, "2025-12-01")).toThrow("newer");
});
function database(fail: string) {
  const calls: string[] = [];
  const db: Database = {
    async run(sql) {
      calls.push(sql);
      if (sql === fail || (fail === "copy" && sql.startsWith("CREATE OR REPLACE TABLE")))
        throw new Error("synthetic failure");
    },
    async rows(sql) {
      calls.push(sql);
      if (sql.includes("duckdb_tables")) return [{ n: 1 }];
      if (sql.includes("SELECT publication,validation"))
        return [{ publication: receipt.publication, validation: receipt }];
      return [{ n: 1 }];
    },
    close() {},
  };
  return { db, calls };
}
test("copy failure rolls back while unknown COMMIT outcomes are never replayed", async () => {
  const copy = database("copy");
  await expect(publish(copy.db, "ambiance_build_abc", receipt, receipt)).rejects.toThrow(
    "synthetic",
  );
  expect(copy.calls.at(-1)).toBe("ROLLBACK");
  expect(copy.calls).not.toContain("COMMIT");
  const commit = database("COMMIT");
  await expect(publish(commit.db, "ambiance_build_abc", receipt, receipt)).rejects.toThrow(
    "COMMIT outcome unknown",
  );
  expect(commit.calls.at(-1)).toBe("COMMIT");
  expect(commit.calls.filter((s) => s === "COMMIT")).toHaveLength(1);
});
test("model SQL targets only the isolated staging database", () => {
  expect(
    stageSql(
      'CREATE TEMP TABLE t AS SELECT * FROM "my_db"."football_staging".players',
      "ambiance_build_abc",
    ),
  ).toBe('CREATE TABLE t AS SELECT * FROM "ambiance_build_abc"."football_staging".players');
  expect(() => stageSql("SELECT 1", "my_db")).toThrow();
});

test("a changing source inventory is rediscovered before rebuilding", async () => {
  const initial = { assets: [asset], excluded: [] };
  const latest = { assets: [{ ...asset, version: "v2" }], excluded: [] };
  const seen: string[] = [];
  let discoveries = 0;
  const result = await withStableInventory(
    initial,
    async (inventory) => {
      seen.push(inventory.assets[0].version);
      if (inventory.assets[0].version === "v1") throw new SourceInventoryChangedError();
      return receipt;
    },
    async () => {
      discoveries++;
      return latest;
    },
  );
  expect(result).toBe(receipt);
  expect(seen).toEqual(["v1", "v2"]);
  expect(discoveries).toBe(1);
  expect(initial.assets[0].version).toBe("v1");
});

test("constantly changing sources stop after three attempts", async () => {
  let attempts = 0;
  let discoveries = 0;
  const inventory = { assets: [asset], excluded: [] };
  await expect(
    withStableInventory(
      inventory,
      async () => {
        attempts++;
        throw new SourceInventoryChangedError();
      },
      async () => {
        discoveries++;
        return inventory;
      },
    ),
  ).rejects.toThrow("Source inventory changed");
  expect(attempts).toBe(3);
  expect(discoveries).toBe(2);
});

test("validation and uncertain publication failures are never automatically replayed", async () => {
  for (const message of [
    "Validation failed",
    "COMMIT outcome unknown",
    "Publication changed during refresh",
  ]) {
    let attempts = 0;
    let discoveries = 0;
    const inventory = { assets: [asset], excluded: [] };
    await expect(
      withStableInventory(
        inventory,
        async () => {
          attempts++;
          throw new Error(message);
        },
        async () => {
          discoveries++;
          return inventory;
        },
      ),
    ).rejects.toThrow(message);
    expect(attempts).toBe(1);
    expect(discoveries).toBe(0);
  }
});

test("stable sources complete without another discovery or rebuild", async () => {
  let attempts = 0;
  const result = await withStableInventory(
    { assets: [asset], excluded: [] },
    async () => {
      attempts++;
      return receipt;
    },
    async () => {
      throw new Error("Unexpected discovery");
    },
  );
  expect(result).toBe(receipt);
  expect(attempts).toBe(1);
});
