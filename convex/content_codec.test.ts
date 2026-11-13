import { expect, test } from "vitest";
import { crc32 } from "node:zlib";
import { deflateSync } from "fflate/browser";
import * as c from "./compact";
import { bytes } from "./native";
import {
  packStoredContent,
  unpackStoredContent,
  nativeBytes,
  logicalJSON,
  estimatedStoredContentBytes,
  storedContentObject,
  MAX_DECODED_BYTES,
  type StoredContent,
} from "./content_codec";
import { Snapshot, ReadBudget, type ActiveSeason } from "./read";
import type { QueryCtx } from "./_generated/server";
import { buildSeason, type SeasonInput } from "./nflverse/model";
import { compactProjection } from "./nflverse/compact_projection";
import { createPlayerBloom, parsePlayerBloom } from "./player_bloom";

const source: Extract<c.Content, { kind: "source" }> = {
  kind: "source",
  source: {
    name: "é 😀 \ud800",
    url: "https://example.org/source",
    rows: 0,
    license: "CC-BY-4.0",
  },
};
const object = async (
  key: string,
  data: c.Content,
  version = 3,
): Promise<c.ContentObject> => ({
  key,
  data,
  hash: await c.contentHash(key, data, version),
});

// An indexed, read-only query seam: no deployment, database client or schema edits.
function reader(
  objects: { key: string; hash: string; data: StoredContent }[],
  root: string,
  budget = new ReadBudget(),
  season = 2026,
) {
  let reads = 0;
  const rows = new Map(objects.map((o) => [o.hash, o]));
  const ctx = {
    db: {
      query: (table: string) => {
        expect(table).toBe("footballContent");
        return {
          withIndex: (name: string, callback: (q: unknown) => void) => {
            expect(name).toBe("by_season_and_hash");
            const filters = new Map<string, unknown>();
            const q = {
              eq: (key: string, value: unknown) => {
                filters.set(key, value);
                return q;
              },
            };
            callback(q);
            expect(filters.get("season")).toBe(season);
            return {
              unique: async () => {
                reads++;
                return rows.get(String(filters.get("hash"))) ?? null;
              },
            };
          },
        };
      },
    },
  } as unknown as QueryCtx;
  return {
    snapshot: new Snapshot(ctx, { season, root } as ActiveSeason, budget),
    reads: () => reads,
  };
}
async function indexed(items: c.ContentObject[], version: number) {
  const objects = [...items],
    pages: (string | null)[] = [];
  for (let bucket = 0; bucket < c.SHARDS; bucket++) {
    const entries = items
      .filter((o) => c.shard(o.key) === bucket)
      .map(({ key, hash }) => ({ key, hash }));
    const page = entries.length
      ? await object(`@index/${bucket}`, { kind: "index", entries }, version)
      : null;
    if (page) objects.push(page);
    pages.push(page?.hash ?? null);
  }
  const root = await object(
    "@root",
    { kind: "manifest", version, teamIds: [], pages },
    version,
  );
  return { objects: [...objects, root], root: root.hash };
}
function fixture(count = 100): SeasonInput {
  const rosters = Array.from({ length: count }, (_, i) => ({
    gsis_id: `00-${String(i + 1).padStart(7, "0")}`,
    season: "2026",
    team: "KC",
    full_name: `José Player ${i}`,
    position: "QB",
    espn_id: String(10000 + i),
  }));
  return {
    season: 2026,
    retrievedAt: "2026-11-01T00:00:00Z",
    teams: [{ team_abbr: "KC", team_name: "Kansas City Chiefs" }],
    players: rosters,
    rosters,
    schedules: [],
    playerStats: [],
    teamStats: [],
    plays: [],
    sources: [
      {
        ...source.source,
        name: "fixture",
        retrievedAt: "2026-11-01T00:00:00Z",
      },
    ],
  };
}

test("native bytes roundtrip Unicode, source fields, null, signed zero, fractions and order", async () => {
  const values: c.Content[] = [
    source,
    {
      kind: "unattributed",
      gameId: "g",
      teamId: null,
      playerId: null,
      sourceRowOrdinal: 0,
      sourcePlayerId: "0",
      reasons: ["missing-team", "sentinel-player-id"],
      sourceIdentity: { updatedAt: "keep", player_id: "0", team: "" },
      metrics: [null, 0, -0, -13, 0.125, Number.MIN_VALUE].map((v) => ({
        c: 0,
        k: 0,
        v,
      })),
    },
  ];
  for (const data of values) {
    const row = await object("test", data),
      packed = packStoredContent(data);
    expect(packed.payload).toBeInstanceOf(ArrayBuffer);
    expect(await unpackStoredContent(packed, row)).toStrictEqual(data);
    expect(packStoredContent(data)).toStrictEqual(packed);
    expect(nativeBytes({ payload: packed.payload })).toBe(
      bytes({ payload: null }) - 4 + packed.payload.byteLength,
    );
    expect(estimatedStoredContentBytes(row)).toBe(
      nativeBytes(storedContentObject(row)) * 5 + 1024,
    );
  }
  expect(await c.contentHash("a", values[1])).not.toBe(
    await c.contentHash("b", values[1]),
  );
  expect(await c.contentHash("a", values[1])).not.toBe(
    await c.contentHash("a", values[1], 2),
  );
  expect(logicalJSON({ updatedAt: "kept" })).toBe('{"updatedAt":"kept"}');
});

test("native byte counting matches UTF-8 JSON for nonbinary Unicode and surrogate values", () => {
  for (const value of [
    "ascii",
    "é",
    "😀",
    "\ud800",
    "\udc00",
    { "😀": ["é", "\ud800", null, -0] },
  ])
    expect(nativeBytes(value)).toBe(bytes(value));
  const payload = new ArrayBuffer(17);
  expect(nativeBytes({ text: "😀", nested: [payload] })).toBe(
    bytes({ text: "😀", nested: [null] }) - 4 + 17,
  );
});

test("adaptive insertion never expands small records and keeps representation-independent hashes", async () => {
  const small = await object("small", { kind: "postings", ids: [] });
  expect(storedContentObject(small).data).toStrictEqual(small.data);
  const tinyList = await object("tiny-list", {
    kind: "list",
    pages: ["a".repeat(64)],
    count: 1,
  });
  expect(storedContentObject(tinyList).data).toStrictEqual(tinyList.data);
  // Tiny plain fast paths still reject invalid logical values instead of relying
  // on JSON.stringify's lossy NaN/Infinity-to-null coercion.
  expect(() =>
    storedContentObject({
      ...tinyList,
      data: { kind: "list", pages: [], count: NaN },
    }),
  ).toThrow("NONFINITE_CONTENT");
  expect(
    await unpackStoredContent(storedContentObject(small).data, small),
  ).toStrictEqual(small.data);
  const large = await object("large", {
    kind: "postings",
    ids: Array(100).fill("repeated-player-id"),
  });
  expect(storedContentObject(large).data.kind).toBe("packed");
  expect(nativeBytes(storedContentObject(large))).toBeLessThan(
    nativeBytes(large),
  );
  expect(
    await unpackStoredContent(storedContentObject(large).data, large),
  ).toStrictEqual(large.data);
});

test("bounded encode accepts exact limit, rejects overflow, deep graphs and non-JSON values", async () => {
  const empty: c.Content = { kind: "postings", ids: [""] };
  const overhead = bytes(empty);
  const data: c.Content = {
    kind: "postings",
    ids: ["a".repeat(MAX_DECODED_BYTES - overhead)],
  };
  const row = await object("boundary", data),
    packed = packStoredContent(data);
  expect(packed.decodedBytes).toBe(MAX_DECODED_BYTES);
  expect(await unpackStoredContent(packed, row)).toStrictEqual(data);
  expect(() =>
    packStoredContent({ kind: "postings", ids: [data.ids[0] + "a"] }),
  ).toThrow("CONTENT_DECODE_LIMIT");
  for (const value of [undefined, Infinity, NaN, 1n, new ArrayBuffer(1)])
    expect(() => logicalJSON({ value })).toThrow();
  let deep: unknown = null;
  for (let i = 0; i < 34; i++) deep = [deep];
  expect(() => logicalJSON(deep)).toThrow("CONTENT_STRUCTURE_LIMIT");
  expect(() => logicalJSON(new Array(8193).fill(0))).toThrow(
    "CONTENT_STRUCTURE_LIMIT",
  );
});

test("rejects corruption, wrong identity, unsupported codecs, lengths, trailing bytes and bombs", async () => {
  const row = await object("source", source),
    packed = packStoredContent(source);
  const corrupt = packed.payload.slice(0);
  new Uint8Array(corrupt)[0] ^= 1;
  await expect(
    unpackStoredContent({ ...packed, payload: corrupt }, row),
  ).rejects.toThrow("CHECKSUM");
  await expect(
    unpackStoredContent(packed, { ...row, key: "wrong" }),
  ).rejects.toThrow("HASH");
  await expect(
    unpackStoredContent(
      { ...packed, version: 9 } as unknown as StoredContent,
      row,
    ),
  ).rejects.toThrow("INVALID_PACKED");
  for (const decodedBytes of [-1, 0, 1.1, 59_001, Infinity])
    await expect(
      unpackStoredContent({ ...packed, decodedBytes }, row),
    ).rejects.toThrow("INVALID_PACKED");
  for (const decodedBytes of [
    1,
    packed.decodedBytes - 1,
    packed.decodedBytes + 1,
  ])
    await expect(
      unpackStoredContent({ ...packed, decodedBytes }, row),
    ).rejects.toThrow("CORRUPT");
  const trailing = new Uint8Array(packed.payload.byteLength + 1);
  trailing.set(new Uint8Array(packed.payload));
  await expect(
    unpackStoredContent({ ...packed, payload: trailing.buffer }, row),
  ).rejects.toThrow("CHECKSUM");
  const bomb = deflateSync(new Uint8Array(2_000_000), { level: 9 });
  await expect(
    unpackStoredContent(
      {
        ...packed,
        payload: bomb.slice().buffer,
        checksum: crc32(bomb),
        decodedBytes: MAX_DECODED_BYTES,
      },
      row,
    ),
  ).rejects.toThrow("CORRUPT");
  const malformed = new TextEncoder().encode('{"kind":"postings","ids":[7]}');
  const payload = deflateSync(malformed);
  await expect(
    unpackStoredContent(
      {
        ...packed,
        payload: payload.slice().buffer,
        checksum: crc32(payload),
        decodedBytes: malformed.length,
      },
      row,
    ),
  ).rejects.toThrow("CORRUPT");
});

test("generic hash/get/pages and missing keys read plain projection 2 and packed projection 3", async () => {
  for (const version of [2, 3]) {
    const page = await object("pages/0", source, version);
    const list = await object(
      "sources",
      { kind: "list", pages: [page.hash], count: 1 },
      version,
    );
    const plan = await indexed([page, list], version);
    const { snapshot } = reader(
      plan.objects.map((o) => (version === 2 ? o : storedContentObject(o))),
      plan.root,
    );
    expect(await snapshot.hash(page.hash)).toStrictEqual(source);
    expect(await snapshot.get("pages/0")).toStrictEqual(source);
    expect(await snapshot.pages("sources")).toStrictEqual([source]);
    expect(await snapshot.get("missing")).toBeNull();
  }
});

test("grouped projection preserves every player; legacy 2026 details and generic p/ reads remain compatible", async () => {
  const input = fixture(200),
    projection = buildSeason(input);
  const plan = await compactProjection(projection, false);
  const root = plan.objects.find((o) => o.hash === plan.root)!.data;
  if (root.kind !== "manifest" || !root.playerBloom)
    throw new Error("MISSING_BLOOM");
  const contains = parsePlayerBloom(root.playerBloom);
  for (const player of projection.players)
    expect(contains(player.id)).toBe(true);
  const packed = reader(plan.objects.map(storedContentObject), plan.root);
  expect(plan.nativeIndexBytes).toBe(
    plan.objects.reduce((sum, o) => sum + estimatedStoredContentBytes(o), 0),
  );
  const details = plan.objects.flatMap((o) =>
    o.data.kind === "details" ? o.data.items : [],
  );
  expect(details).toHaveLength(projection.players.length);
  const legacy = await indexed(
    await Promise.all(details.map((d) => object(`p/${d.player.id}`, d, 2))),
    2,
  );
  const plain = reader(legacy.objects, legacy.root);
  for (const player of projection.players) {
    const expected = details.find((d) => d.player.id === player.id)!;
    expect(await packed.snapshot.player(player.id)).toStrictEqual(expected);
    expect(await packed.snapshot.get(`p/${player.id}`)).toStrictEqual(expected);
    expect(await plain.snapshot.player(player.id)).toStrictEqual(expected);
  }
  const id = projection.players[0].id;
  const cold = reader(plan.objects.map(storedContentObject), plan.root);
  expect(await cold.snapshot.player(id)).not.toBeNull();
  expect(cold.reads()).toBeLessThanOrEqual(3 + c.MAX_DETAIL_DEPTH);
  expect(await cold.snapshot.player("absent")).toBeNull();
  expect(await packed.snapshot.players()).toEqual(
    [...projection.players].sort(
      (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
    ),
  );
  expect(await packed.snapshot.alias("player", "10000")).toBe(id);
  expect((await packed.snapshot.names("josé")).length).toBe(200);
  expect((await packed.snapshot.names("jose")).length).toBe(200);
});

test("deterministic detail partitions split decoded size and reuse unrelated leaves on insert", async () => {
  function largeDetails(count: number) {
    const projection = buildSeason(fixture(count));
    for (const row of projection.details)
      row.detail.metrics = c.expand(
        Array.from({ length: 150 }, (_, v) => ({ c: 0, k: 0, v })),
      );
    return projection;
  }
  const plan = await compactProjection(largeDetails(1000), false);
  expect(plan.objects.some((o) => o.data.kind === "detailIndex")).toBe(true);
  const repeated = await compactProjection(largeDetails(1000), false);
  expect(repeated.objects).toStrictEqual(plan.objects);
  const next = await compactProjection(largeDetails(1001), false);
  const inserted = "00-0001001",
    bucket = c.detailShard(inserted);
  const nextByKey = new Map(next.objects.map((o) => [o.key, o.hash]));
  for (const row of plan.objects.filter(
    (o) =>
      o.key.startsWith("details/") &&
      !o.key.startsWith(`details/${bucket}/`) &&
      o.key !== `details/${bucket}`,
  ))
    expect(nextByKey.get(row.key)).toBe(row.hash);
  const r = reader(plan.objects.map(storedContentObject), plan.root);
  for (const id of ["00-0000001", "00-0000500", "00-0001000"])
    expect((await r.snapshot.player(id))?.player.id).toBe(id);
  for (const row of plan.objects) {
    expect(bytes(row) + 512).toBeLessThanOrEqual(60_000);
    expect(packStoredContent(row.data).decodedBytes).toBeLessThanOrEqual(
      MAX_DECODED_BYTES,
    );
  }
}, 30_000);

test("unattributed player/team ordinals cannot collide and all source evidence survives", async () => {
  const projection = buildSeason(fixture(1));
  projection.unattributed = (["playerStats", "teamStats"] as const).map(
    (sourceDataset) => ({
      sourceDataset,
      sourceRowOrdinal: 0,
      sourcePlayerId: null,
      playerId: null,
      gameId: "source-game",
      teamId: null,
      reasons: ["missing-player-id", "missing-team"],
      sourceIdentity: {
        player_id: "",
        team: "",
        updatedAt: "semantic-evidence",
        source_record_id: "local-0",
      },
      metrics: c.expand([
        { c: 0, k: 0, v: null },
        { c: 0, k: 1, v: 0 },
      ]),
    }),
  );
  const plan = await compactProjection(projection, false);
  for (const row of projection.unattributed) {
    const item = plan.objects.find(
      (o) => o.key === `unattributed/${row.sourceDataset}/0`,
    )!;
    expect(
      await unpackStoredContent(packStoredContent(item.data), item),
    ).toStrictEqual({
      ...row,
      kind: "unattributed",
      metrics: c.facts(row.metrics),
    });
    if (item.data.kind !== "unattributed") throw new Error("test shape");
    expect(
      await c.contentHash(item.key, {
        ...item.data,
        sourceIdentity: {
          ...item.data.sourceIdentity,
          updatedAt: "different-evidence",
        },
      }),
    ).not.toBe(item.hash);
  }
});

test("Bloom negatives read only each root across 107 snapshots, including generic get and totals", async () => {
  const projection = buildSeason(fixture(200));
  const ids = projection.players.map((p) => p.id);
  const plan = await compactProjection(projection, false, true);
  expect(projection.players).toEqual([]); // releaseInput must not empty the filter
  const root = plan.objects.find((o) => o.key === "@root")!;
  if (root.data.kind !== "manifest" || !root.data.playerBloom)
    throw new Error("MISSING_BLOOM");
  const contains = parsePlayerBloom(root.data.playerBloom);
  for (const id of ids) expect(contains(id)).toBe(true);
  expect(bytes(root) + 512).toBeLessThanOrEqual(c.MAX_DOCUMENT_BYTES);
  let missing = "absent";
  for (let i = 0; contains(missing); i++) missing = `absent-${i}`;
  const budget = new ReadBudget();
  let reads = 0;
  for (let season = 1920; season <= 2026; season++) {
    // Only the root is available: any accidental index/detail/totals access fails.
    const r = reader([storedContentObject(root)], root.hash, budget, season);
    expect(await r.snapshot.totals(missing)).toEqual([]);
    expect(await r.snapshot.get(`p/${missing}`)).toBeNull();
    expect(await r.snapshot.player(missing)).toBeNull();
    reads += r.reads();
  }
  expect(reads).toBe(107);
});

test("v3 without Bloom and false positives use normal routing; v2 ignores Bloom hints", async () => {
  const plan = await compactProjection(buildSeason(fixture(20)), false);
  const root = plan.objects.find((o) => o.key === "@root")!;
  if (root.data.kind !== "manifest") throw new Error("test shape");
  const { playerBloom, ...withoutBloom } = root.data;
  expect(playerBloom).toBeDefined();
  const id = "00-0000001";
  for (const data of [
    withoutBloom,
    { ...withoutBloom, playerBloom: "b1:" + "_".repeat(5461) + "D" },
  ]) {
    const replacement = await object("@root", data);
    const r = reader(
      [...plan.objects.filter((o) => o !== root), replacement].map(
        storedContentObject,
      ),
      replacement.hash,
    );
    expect((await r.snapshot.get(`p/${id}`))?.kind).toBe("player");
    expect(r.reads()).toBeGreaterThan(1);
    expect(await r.snapshot.player("absent")).toBeNull();
  }
  const detail = plan.objects
    .flatMap((o) => (o.data.kind === "details" ? o.data.items : []))
    .find((d) => d.player.id === id)!;
  const legacy = await indexed([await object(`p/${id}`, detail, 2)], 2);
  const oldRoot = legacy.objects.find((o) => o.key === "@root")!;
  if (oldRoot.data.kind !== "manifest") throw new Error("test shape");
  // Even a well-formed negative hint is not authoritative for a v2 root.
  const replacement = await object(
    "@root",
    { ...oldRoot.data, playerBloom: createPlayerBloom([]) },
    2,
  );
  const r = reader(
    [...legacy.objects.filter((o) => o !== oldRoot), replacement],
    replacement.hash,
  );
  expect(await r.snapshot.player(id)).toEqual(detail);
});

test("malformed Bloom filters throw and valid-looking tampering fails manifest integrity", async () => {
  const plan = await compactProjection(buildSeason(fixture(1)), false);
  const root = plan.objects.find((o) => o.key === "@root")!;
  if (root.data.kind !== "manifest" || !root.data.playerBloom)
    throw new Error("test shape");
  const empty = createPlayerBloom([]);
  for (const playerBloom of [
    "",
    empty.slice(0, -1),
    "b2:" + empty.slice(3),
    empty.slice(0, -1) + "E",
  ]) {
    const invalid = await object("@root", { ...root.data, playerBloom });
    const r = reader([storedContentObject(invalid)], invalid.hash);
    await expect(r.snapshot.player("00-0000001")).rejects.toThrow(
      "INVALID_PLAYER_BLOOM",
    );
    await expect(r.snapshot.totals("00-0000001")).rejects.toThrow(
      "INVALID_PLAYER_BLOOM",
    );
    expect(r.reads()).toBe(1);
  }
  const tampered = storedContentObject({
    ...root,
    data: { ...root.data, playerBloom: empty },
  });
  await expect(
    reader([tampered], root.hash).snapshot.player("00-0000001"),
  ).rejects.toThrow("CONTENT_HASH_MISMATCH");
});

test("read budgets charge actual binary bytes and decoded cache size separately", () => {
  const budget = new ReadBudget();
  expect(() =>
    budget.check([{ data: new ArrayBuffer(8 * 1024 ** 2 + 1) }], 1),
  ).toThrow("read budget");
  const decoded = new ReadBudget(),
    packed = packStoredContent(source);
  expect(() => {
    for (let i = 0; i < 150; i++)
      decoded.decoded({ ...packed, decodedBytes: 59_000 });
  }).toThrow("decoded read budget");
});
