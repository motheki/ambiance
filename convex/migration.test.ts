/// <reference types="vite/client" />
import { expect, test } from "vitest";
import { convexTest } from "convex-test";
import { gzipSync, strToU8 } from "fflate";
import schema from "./schema";
import { api, internal } from "./_generated/api";
import type { NflPlayer } from "../src/lib/nfl-types";
const modules = import.meta.glob([
  "./**/*.ts",
  "./_generated/*.js",
  "!./**/*.test.ts",
]);
const pub = "0123456789abcdef01234567-convex-v1";
const sha = "a".repeat(64);
const now = "2026-10-31T20:00:00Z";
const player = (id: string, name: string, yards: number | null): NflPlayer => ({
  id,
  name,
  position: "QB",
  team: "KC",
  season: 2024,
  jersey: null,
  height: null,
  weight: null,
  college: null,
  headshot: null,
  status: null,
  games: 2,
  passingYards: yards,
  passingTds: null,
  interceptions: 0,
  rushingYards: null,
  rushingTds: null,
  receivingYards: null,
  receivingTds: null,
  receptions: null,
  targets: null,
  fantasyPoints: null,
  rating: null,
});
async function projection(key: string, value: unknown) {
  const raw = strToU8(JSON.stringify(value));
  const data = gzipSync(raw);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    data.buffer as ArrayBuffer,
  );
  return {
    key,
    data: data.buffer as ArrayBuffer,
    rawBytes: raw.length,
    sha256: [...new Uint8Array(digest)]
      .map((v) => v.toString(16).padStart(2, "0"))
      .join(""),
  };
}
async function fixture() {
  const t = convexTest(schema, modules);
  const players = [
    player("1", "Test Quarterback", 400),
    player("2", "Other Quarterback", 400),
    player("3", "Unobserved Player", null),
  ];
  const values: [string, unknown][] = [
    ["seasons", [{ season: 2024, coverage: [], sources: [], updatedAt: now }]],
    ["players/2024", players],
    [
      "teams/2024",
      [
        {
          id: "KC",
          abbreviation: "KC",
          name: "Kansas City",
          logo: null,
          conference: null,
          division: null,
        },
      ],
    ],
    ["games/2024", []],
    ...players.map((p): [string, unknown] => [
      `history/${p.id}`,
      { seasonStats: [p], careerMetrics: [] },
    ]),
    ["metricSeasons/passingYards/2", [2024]],
    [
      "statistics/passingYards/2/2024/all",
      players.slice(0, 2).map((p) => ({
        playerId: p.id,
        name: p.name,
        position: p.position,
        team: "KC",
        season: 2024,
        value: 400,
        perGame: 200,
        qualified: true,
      })),
    ],
  ];
  const items = await Promise.all(
    values.map(([key, value]) => projection(key, value)),
  );
  const batch = {
    publication: pub,
    batch: 0,
    sha256: sha,
    rows: { table: "views" as const, items },
  };
  await t.mutation(internal.migration.put, batch);
  await t.mutation(internal.migration.put, {
    publication: pub,
    batch: 0,
    sha256: sha,
    rows: {
      table: "names",
      items: [
        { playerId: "1", searchName: "testquarterback test quarterback" },
      ],
    },
  });
  await t.mutation(internal.migration.put, {
    publication: pub,
    batch: 0,
    sha256: sha,
    rows: {
      table: "aliases",
      items: [{ kind: "player", alias: "99", target: "1" }],
    },
  });
  const publish = {
    publication: pub,
    sources: [],
    updatedAt: now,
    snapshotSha256: sha,
    expected: { views: items.length, names: 1, aliases: 1 },
    sourceCounts: { seasons: 1, players: 3, games: 0 },
    archiveParts: 0,
  };
  return { t, batch, publish };
}
test("incomplete imports remain invisible and cannot publish", async () => {
  const { t, publish } = await fixture();
  await expect(t.query(api.football.seasons, {})).rejects.toThrow();
  await expect(
    t.mutation(internal.migration.publish, {
      ...publish,
      expected: { ...publish.expected, views: 50 },
    }),
  ).rejects.toThrow("COUNT_MISMATCH");
  await expect(t.query(api.football.seasons, {})).rejects.toThrow();
});
test("retry is idempotent; changed batches and active publication writes fail", async () => {
  const { t, batch, publish } = await fixture();
  expect(await t.mutation(internal.migration.put, batch)).toBe(
    batch.rows.items.length,
  );
  await expect(
    t.mutation(internal.migration.put, { ...batch, sha256: "b".repeat(64) }),
  ).rejects.toThrow("BATCH_CHANGED");
  await t.mutation(internal.migration.publish, publish);
  await expect(
    t.mutation(internal.migration.put, { ...batch, batch: 1 }),
  ).rejects.toThrow("PUBLICATION_IS_IMMUTABLE");
});
test("aliases, historical fallback, nulls and explicit zeros survive publication", async () => {
  const { t, publish } = await fixture();
  await t.mutation(internal.migration.publish, publish);
  const profile = await t.query(api.football.playerProfile, {
    id: "99",
    season: 2025,
  });
  expect(profile?.player).toMatchObject({
    id: "1",
    interceptions: 0,
    rushingYards: null,
  });
  expect(profile?.seasonFallback).toEqual({ requested: 2025, selected: 2024 });
  const search = await t.query(api.football.search, {
    query: "quarterback",
    season: 2024,
    limit: 1,
  });
  expect(search.total).toBe(2);
  expect(search.hasMore).toBe(true);
  expect(await t.query(api.football.dataset, { season: 1920 })).toBeNull();
});
test("question rankings preserve ties and per-game denominators", async () => {
  const { t, publish } = await fixture();
  await t.mutation(internal.migration.publish, publish);
  const totals = await t.query(api.questions.ask, {
    question: "most passing yards in 2024",
  });
  expect(totals.rows.map((r) => [r.rank, r.value])).toEqual([
    [1, 400],
    [1, 400],
  ]);
  const rates = await t.query(api.questions.ask, {
    question: "most passing yards per game in 2024",
  });
  expect(rates.rows.map((r) => r.value)).toEqual([200, 200]);
});
test("malformed compressed data and oversized expansion are rejected", async () => {
  const t = convexTest(schema, modules);
  const item = await projection("seasons", []);
  await expect(
    t.mutation(internal.migration.put, {
      publication: pub,
      batch: 0,
      sha256: sha,
      rows: { table: "views", items: [{ ...item, rawBytes: 9 * 1024 * 1024 }] },
    }),
  ).rejects.toThrow("INVALID_VIEW");
  await expect(
    t.mutation(internal.migration.put, {
      publication: pub,
      batch: 0,
      sha256: sha,
      rows: { table: "views", items: [{ ...item, rawBytes: 100 }] },
    }),
  ).rejects.toThrow("INVALID_COMPRESSED_SIZE");
});

test("checksum corruption is rejected and cleanup cannot remove active data", async () => {
  const { t, publish } = await fixture();
  const item = await projection("game/unused", {});
  await expect(
    t.mutation(internal.migration.put, {
      publication: pub,
      batch: 1,
      sha256: sha,
      rows: { table: "views", items: [{ ...item, sha256: "b".repeat(64) }] },
    }),
  ).rejects.toThrow("VIEW_HASH_MISMATCH");
  await t.mutation(internal.migration.publish, publish);
  await expect(
    t.mutation(internal.migration.prune, { publication: pub }),
  ).rejects.toThrow("CANNOT_PRUNE_ACTIVE");
  expect(await t.query(api.football.seasons, {})).toEqual([2024]);
});

test("archive receipts validate stored bytes and reject incorrect hashes", async () => {
  const t = convexTest(schema, modules);
  const bytes = new TextEncoder().encode("private source fixture");
  const storageId = await t.run((ctx) => ctx.storage.store(new Blob([bytes])));
  const hash = btoa(
    String.fromCharCode(
      ...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
    ),
  );
  const args = {
    publication: pub,
    part: 0,
    storageId,
    bytes: bytes.length,
    sha256: hash,
  };
  await expect(
    t.mutation(internal.migration.archive, { ...args, sha256: "wrong" }),
  ).rejects.toThrow("ARCHIVE_HASH_MISMATCH");
  await t.mutation(internal.migration.archive, args);
  await t.mutation(internal.migration.archive, args);
  expect(
    await t.query(internal.migration.archives, { publication: pub }),
  ).toEqual([{ part: 0, bytes: bytes.length, sha256: hash }]);
});

test("the publication fence handles DuckDB timestamps and rejects older data", async () => {
  const { t, publish } = await fixture();
  await t.mutation(internal.migration.publish, {
    ...publish,
    updatedAt: "2026-10-31 15:11:31.163119-05",
  });
  await expect(
    t.mutation(internal.migration.publish, {
      ...publish,
      updatedAt: "2026-10-30T20:00:00Z",
    }),
  ).rejects.toThrow("STALE_PUBLICATION");
});

async function commonSurnameFixture(currentNoise = false) {
  const { t, publish } = await fixture();
  await t.mutation(internal.migration.publish, publish);
  const target = player("9001", "Zach Smith", 400);
  const unrelated = Array.from({ length: 60 }, (_, i) => ({
    ...player(String(100 + i), `Aaron ${i} Smith`, null),
    position: "WR",
    team: "NYJ",
    season: currentNoise ? 2024 : 1980,
  }));
  await t.run(async (ctx) => {
    async function replace(key: string, value: unknown) {
      const data = { publication: pub, ...(await projection(key, value)) };
      const old = await ctx.db
        .query("footballViews")
        .withIndex("by_publication_and_key", (q) =>
          q.eq("publication", pub).eq("key", key),
        )
        .unique();
      if (old) await ctx.db.replace("footballViews", old._id, data);
      else await ctx.db.insert("footballViews", data);
    }
    await replace("players/2024", [target, ...(currentNoise ? unrelated : [])]);
    for (const p of [...unrelated, target]) {
      await replace(`history/${p.id}`, { seasonStats: [p], careerMetrics: [] });
      await ctx.db.insert("footballNames", {
        publication: pub,
        playerId: p.id,
        searchName: `${p.name.toLowerCase().replaceAll(" ", "")} smith`,
      });
    }
    await replace("statistics/passingYards/2/2024/all", [
      {
        playerId: target.id,
        name: target.name,
        position: "QB",
        team: "KC",
        season: 2024,
        value: 400,
        perGame: 200,
        qualified: true,
      },
    ]);
  });
  return t;
}

test("season scope excludes common-surname matches from unrelated eras", async () => {
  const t = await commonSurnameFixture();
  const result = await t.query(api.questions.ask, {
    question: "Find Smith in 2024",
  });
  expect(result.matches?.map((p) => p.playerId)).toEqual(["9001"]);
});

test("historical team and position scopes apply before limiting name matches", async () => {
  const t = await commonSurnameFixture();
  for (const question of [
    "Find Smith for the Chiefs",
    "Find quarterback Smith",
  ]) {
    const result = await t.query(api.questions.ask, { question });
    expect(result.matches?.map((p) => p.playerId)).toEqual(["9001"]);
  }
});

test("passing disambiguation happens before a common surname fills the result limit", async () => {
  const t = await commonSurnameFixture(true);
  const result = await t.query(api.questions.ask, {
    question: "Smith passing yards in 2024",
  });
  expect(result.kind).toBe("statistics");
  expect(result.rows).toMatchObject([{ playerId: "9001", value: 400 }]);
});

test("the UI season scopes a surname while retired players retain fallback", async () => {
  const t = await commonSurnameFixture();
  const scoped = await t.query(api.questions.ask, {
    question: "Smith passing yards",
    season: 2024,
  });
  expect(scoped.rows).toMatchObject([{ playerId: "9001", value: 400 }]);
  const retired = await t.query(api.questions.ask, {
    question: "Zach Smith passing yards",
    season: 2025,
  });
  expect(retired.season).toBe(2024);
  expect(retired.rows).toMatchObject([{ playerId: "9001", value: 400 }]);
});
