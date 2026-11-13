import { v, type Infer } from "convex/values";
import * as t from "./validators";
import { bytes, digest } from "./native";
import { logicalJSON, nativeBytes, packedContent } from "./content_encoding";
import { estimatedStoredContentBytes } from "./content_codec";
import { metric } from "./nflverse/model_metrics";
import type { FootballMetric, NflPlayer } from "../src/lib/nfl-types";
import {
  QUESTION_METRICS,
  type QuestionMetric,
} from "../src/lib/nfl-question-catalog";

// Bump when projection/catalog semantics change. Retrieval receipts are not content.
export const PROJECTION_VERSION = 3;
export const readableProjection = (version: number) =>
  version === 2 || version === 3;
export const DETAIL_SHARDS = 32;
export const MAX_DETAIL_DEPTH = 12; // <=16 native reads for a cold player lookup
export const SHARDS = 128;
export const MAX_DOCUMENT_BYTES = 60_000; // includes our envelope; reserve for Convex system fields
export const MAX_BATCH_BYTES = 400_000;
export const MAX_BATCH_OBJECTS = 64; // bounds both domain batches and native GC journals
export const CONTROL_BYTES = 256_000; // bounded per-run metadata, pointer + index copies
export const BATCH_CONTROL_BYTES = 8192;
export const MAX_BATCH_REFERENCES = 128; // <=8 MiB worst-case child payload reads
const categories = [
  "passing",
  "rushing",
  "receiving",
  "fumbles",
  "defensive",
  "kicking",
  "punting",
  "returns",
  "fantasy",
  "team",
  "record",
  "derived",
];
const keys = [
  ...new Set([
    ...QUESTION_METRICS.flatMap((m) => [
      m.observedKey,
      ...(m.denominator ? [m.denominator] : []),
    ]),
    "sackYardsLost",
    "fumbles",
    "fumblesLost",
    "interceptionYards",
    "defensiveTouchdowns",
    "extraPointAttempts",
    "puntsInside20",
    "kickReturns",
    "puntReturns",
    "fantasyPoints",
    "games",
    "wins",
    "losses",
    "ties",
    "points_for",
    "points_against",
    "passerRating",
  ]),
].sort();
function codes(category: string, key: string) {
  const a = categories.indexOf(category),
    b = keys.indexOf(key);
  if (a < 0 || b < 0) throw new Error(`UNKNOWN_METRIC:${category}/${key}`);
  return { category: a, key: b };
}
export const completeCode = (value: string) => {
  const [category, key] = value.split("/");
  const code = codes(category, key);
  return code.category * 1000 + code.key;
};
export const completeName = (value: number) =>
  `${categories[Math.floor(value / 1000)]}/${keys[value % 1000]}`;
// Native numeric catalog facts: c=category, k=key, v=value (null is NOT zero).
export const fact = v.object({
  c: v.number(),
  k: v.number(),
  v: v.union(v.number(), v.null()),
});
export const compactPlayer = t.player
  .omit("summaryMetrics")
  .extend({ summaryMetrics: v.optional(v.array(fact)) });
export const scope = v.object({
  seasonType: v.number(),
  scopeTeam: v.string(),
  games: v.number(),
  metrics: v.array(fact),
  completeKeys: v.array(v.number()),
  sameAs: v.optional(v.number()),
});
export const total = v.object({
  playerId: v.string(),
  name: v.string(),
  position: v.string(),
  team: v.union(v.string(), v.null()),
  scopes: v.array(scope),
});
export const searchItem = v.object({
  id: v.string(),
  name: v.string(),
  folded: v.string(),
  compact: v.string(),
  team: v.union(v.string(), v.null()),
  position: v.string(),
  games: v.union(v.number(), v.null()),
  production: v.number(),
});
export const entry = v.object({ key: v.string(), hash: v.string() });
export const playerDetail = v.object({
  kind: v.literal("player"),
  player: compactPlayer,
  metrics: v.array(fact),
  gameIds: v.array(v.string()),
});
export const data = v.union(
  playerDetail,
  v.object({ kind: v.literal("details"), items: v.array(playerDetail) }),
  v.object({
    kind: v.literal("detailIndex"),
    pages: v.array(v.union(v.string(), v.null())),
  }),
  v.object({
    kind: v.literal("team"),
    team: t.team,
    metrics: v.array(fact),
    roster: v.array(v.string()),
    gameIds: v.array(v.string()),
  }),
  v.object({
    kind: v.literal("game"),
    game: t.game,
    appearances: v.array(v.string()),
    teamStats: v.array(
      v.object({ teamId: v.string(), metrics: v.array(fact) }),
    ),
    chunks: v.array(
      v.object({ hash: v.string(), start: v.number(), count: v.number() }),
    ),
    playCount: v.number(),
    playDetailAvailable: v.boolean(),
  }),
  v.object({ kind: v.literal("players"), items: v.array(compactPlayer) }),
  v.object({ kind: v.literal("games"), items: v.array(t.game) }),
  v.object({
    kind: v.literal("appearances"),
    items: v.array(
      v.object({
        playerId: v.string(),
        team: v.union(v.string(), v.null()),
        metrics: v.array(fact),
      }),
    ),
  }),
  v.object({
    kind: v.literal("plays"),
    gameId: v.string(),
    start: v.number(),
    plays: t.gameProfile.fields.plays,
  }),
  v.object({ kind: v.literal("totals"), items: v.array(total) }),
  v.object({
    kind: v.literal("aliases"),
    items: v.array(
      v.object({
        kind: v.union(v.literal("player"), v.literal("game")),
        alias: v.string(),
        target: v.string(),
      }),
    ),
  }),
  v.object({ kind: v.literal("search"), items: v.array(searchItem) }),
  v.object({
    kind: v.literal("matches"),
    groups: v.array(
      v.object({
        gram: v.string(),
        ids: v.array(v.string()),
        count: v.number(),
      }),
    ),
  }),
  v.object({ kind: v.literal("postings"), ids: v.array(v.string()) }),
  v.object({
    kind: v.literal("unattributed"),
    gameId: v.string(),
    teamId: v.union(v.string(), v.null()),
    sourceRowOrdinal: v.number(),
    sourcePlayerId: v.union(v.string(), v.null()),
    // Optional only for existing plain projection-2 sentinel observations.
    playerId: v.optional(v.union(v.string(), v.null())),
    sourceDataset: v.optional(
      v.union(v.literal("playerStats"), v.literal("teamStats")),
    ),
    reasons: v.optional(
      v.array(
        v.union(
          v.literal("missing-player-id"),
          v.literal("sentinel-player-id"),
          v.literal("invalid-player-id"),
          v.literal("team-player"),
          v.literal("missing-team"),
        ),
      ),
    ),
    sourceIdentity: v.optional(v.record(v.string(), v.string())),
    metrics: v.array(fact),
  }),
  v.object({
    kind: v.literal("list"),
    pages: v.array(v.string()),
    count: v.number(),
  }),
  v.object({ kind: v.literal("source"), source: t.source.omit("retrievedAt") }),
  v.object({ kind: v.literal("index"), entries: v.array(entry) }),
  v.object({
    kind: v.literal("manifest"),
    version: v.number(),
    teamIds: v.array(v.string()),
    pages: v.array(v.union(v.string(), v.null())),
    // Optional for plain v2 and early v3 snapshots. Only v3 readers trust this hint.
    playerBloom: v.optional(v.string()),
  }),
);
// Logical mutation transport stays typed and uncompressed. Schema stores this
// union so existing plain projection-2 snapshots remain valid during rollout.
export const storedData = v.union(data, packedContent);
export const object = v.object({ key: v.string(), hash: v.string(), data });
export type Content = Infer<typeof data>;
export type ContentObject = Infer<typeof object>;
export type Entry = Infer<typeof entry>;
export type SearchItem = Infer<typeof searchItem>;
export type Total = Infer<typeof total>;
export type Scope = Infer<typeof scope>;
export const facts = (metrics: FootballMetric[]) =>
  metrics.map(({ category, key, value }) => {
    const code = codes(category, key);
    return { c: code.category, k: code.key, v: value };
  });
export function expand(metrics: Infer<typeof fact>[]): FootballMetric[] {
  return metrics.map(({ c: categoryCode, k: keyCode, v: value }) => {
    const category = categories[categoryCode],
      key = keys[keyCode];
    if (!category || !key) throw new Error("UNKNOWN_METRIC_CODE");
    if (category === "derived" && key === "passerRating")
      return {
        ...metric(category, key, value, "Passer rating (observed REG games)"),
        displayValue: value === null ? null : value.toFixed(1),
      };
    return metric(
      category,
      key,
      value,
      category === "record" ? key.replaceAll("_", " ") : undefined,
    );
  });
}
export function packPlayer(p: NflPlayer): Infer<typeof compactPlayer> {
  const { summaryMetrics, ...rest } = p;
  return {
    ...rest,
    ...(summaryMetrics ? { summaryMetrics: facts(summaryMetrics) } : {}),
  };
}
export function unpackPlayer(p: Infer<typeof compactPlayer>): NflPlayer {
  const { summaryMetrics, ...rest } = p;
  return {
    ...rest,
    ...(summaryMetrics ? { summaryMetrics: expand(summaryMetrics) } : {}),
  };
}
export function appearancePlayer(
  player: NflPlayer,
  team: string | null,
): NflPlayer {
  const { summaryMetrics: _summary, ...base } = player;
  void _summary;
  return {
    ...base,
    team,
    games: null,
    passingYards: null,
    passingTds: null,
    interceptions: null,
    rushingYards: null,
    rushingTds: null,
    receivingYards: null,
    receivingTds: null,
    receptions: null,
    targets: null,
    fantasyPoints: null,
    rating: null,
  };
}
function idHash(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++)
    hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export const shard = (key: string): number => idHash(key) % SHARDS;
export const detailShard = (id: string): number => idHash(id) % DETAIL_SHARDS;
export function detailBranch(id: string, depth: number): number {
  if (!Number.isInteger(depth) || depth < 0 || depth >= MAX_DETAIL_DEPTH)
    throw new Error("DETAIL_DEPTH_LIMIT");
  return (idHash(id) >>> (5 + depth)) & 1;
}
// Canonical ordering, not insertion order. Deliberately explicit timestamp omission:
// event dates/clocks are semantic and must never be removed.
const receipts = new Set([
  "retrievedAt",
  "updatedAt",
  "fetchedAt",
  "downloadedAt",
  "ingestedAt",
  "importedAt",
  "publishedAt",
  "lastModified",
  "last_modified",
  "retrieved_at",
  "updated_at",
]);
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k, v]) => !receipts.has(k) && v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, canonical(v)]),
    );
  if (typeof value === "number" && !Number.isFinite(value))
    throw new Error("NONFINITE_CONTENT");
  return value;
}
// Same bytes as JSON.stringify(canonical(value)), without a second object graph.
// Used by the Node planner; mutation-side hashes remain an independent check.
export function canonicalJSON(
  value: unknown,
  immutableLeaves?: WeakMap<object, string>,
): string {
  function encode(value: unknown): string | undefined {
    if (Array.isArray(value)) {
      const parts = new Array<string>(value.length);
      for (let i = 0; i < value.length; i++)
        parts[i] = encode(value[i]) ?? "null";
      return `[${parts.join(",")}]`;
    }
    if (value && typeof value === "object") {
      const cached = immutableLeaves?.get(value);
      if (cached !== undefined) return cached;
      const row = value as Record<string, unknown>;
      const index = (key: string) =>
        String(Number(key) >>> 0) === key && Number(key) < 0xffffffff;
      // Object.fromEntries reorders array-index keys numerically even after its
      // locale sort. Match that JSON enumeration behavior too.
      const keys = Object.keys(row)
        .filter((key) => !receipts.has(key))
        .sort((a, b) =>
          index(a)
            ? index(b)
              ? Number(a) - Number(b)
              : -1
            : index(b)
              ? 1
              : a.localeCompare(b),
        );
      const parts: string[] = [];
      for (const key of keys) {
        const item = encode(row[key]);
        if (item !== undefined) parts.push(`${JSON.stringify(key)}:${item}`);
      }
      const encoded = `{${parts.join(",")}}`;
      // The planner shares frozen scalar facts. Cache only genuinely immutable
      // leaves: shallow-frozen containers and accessors can still change content.
      if (
        immutableLeaves &&
        Object.isFrozen(value) &&
        keys.every((key) => {
          const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
          return (
            "value" in descriptor &&
            (descriptor.value === null ||
              (typeof descriptor.value !== "object" &&
                typeof descriptor.value !== "function"))
          );
        })
      )
        immutableLeaves.set(value, encoded);
      return encoded;
    }
    if (typeof value === "number" && !Number.isFinite(value))
      throw new Error("NONFINITE_CONTENT");
    return JSON.stringify(value);
  }
  const result = encode(value);
  if (result === undefined) throw new Error("UNSERIALIZABLE_CONTENT");
  return result;
}
export async function contentHash(
  key: string,
  data: Content,
  version = PROJECTION_VERSION,
) {
  if (version === 2) return digest(canonical([2, key, data]));
  if (version !== 3) throw new Error("UNSUPPORTED_PROJECTION");
  const result = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(logicalJSON([version, key, data])),
  );
  return Array.from(new Uint8Array(result), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export function estimatedBytes(value: unknown): number {
  // Conservative planning units, NOT measured Convex storage or billing. Reserve
  // five full copies: document, two explicit indexes, two built-in indexes, plus
  // native/system-field overhead. Also over-reserves tables with fewer indexes.
  // Count native ArrayBuffer bytes, not JSON.stringify(ArrayBuffer)'s empty {}.
  return nativeBytes(value) * 5 + 1024;
}
export function children(d: Content): string[] {
  switch (d.kind) {
    case "team":
      return d.roster;
    case "game":
      return [...d.appearances, ...d.chunks.map((c) => c.hash)];
    case "list":
      return d.pages;
    case "index":
      return d.entries.map((e) => e.hash);
    case "manifest":
    case "detailIndex":
      return d.pages.filter((x): x is string => x !== null);
    default:
      return [];
  }
}
export function resolveScope(row: Total, scope: Scope): Scope {
  if (scope.sameAs === undefined) return scope;
  const base = row.scopes[scope.sameAs];
  if (
    !base ||
    base.sameAs !== undefined ||
    base.seasonType !== scope.seasonType ||
    base.games !== scope.games
  )
    throw new Error("INVALID_SCOPE_REFERENCE");
  return { ...base, scopeTeam: scope.scopeTeam };
}
export function publicationBatches(objects: ContentObject[], retired: Entry[]) {
  const batches: { objects: ContentObject[]; retired: Entry[] }[] = [];
  let offset = 0,
    retiredOffset = 0;
  while (offset < objects.length || retiredOffset < retired.length) {
    const batch = {
      objects: [] as ContentObject[],
      retired: retired.slice(retiredOffset, retiredOffset + MAX_BATCH_OBJECTS),
    };
    let size = bytes(batch.retired) + 4,
      references = 0;
    while (
      offset < objects.length &&
      batch.objects.length < MAX_BATCH_OBJECTS
    ) {
      const object = objects[offset];
      const objectBytes = bytes(object);
      const childCount = children(object.data).length;
      if (
        size + objectBytes + 1 >= MAX_BATCH_BYTES ||
        references + childCount > MAX_BATCH_REFERENCES
      )
        break;
      offset++;
      batch.objects.push(object);
      size += objectBytes + 1;
      references += childCount;
    }
    if (!batch.objects.length && !batch.retired.length)
      throw new Error("INVALID_BATCH_PLAN");
    retiredOffset += batch.retired.length;
    batches.push(batch);
  }
  return batches;
}
export function journal(
  batch: { objects: ContentObject[]; retired: Entry[] },
  generation: string,
  ordinal: number,
  hash: string,
) {
  return {
    generation,
    batch: ordinal,
    hash,
    count: batch.objects.length,
    created: batch.objects.map(({ key, hash }) => ({ key, hash })),
    retired: batch.retired,
  };
}
export function publicationWriteBytes(
  batches: ReturnType<typeof publicationBatches>,
  metadata: unknown,
  availableMetrics: string[],
) {
  return (
    CONTROL_BYTES +
    batches.reduce(
      (sum, batch, i) =>
        sum +
        batch.objects.reduce((n, o) => n + estimatedStoredContentBytes(o), 0) +
        estimatedBytes(journal(batch, "g".repeat(32), i, "a".repeat(64))) +
        estimatedBytes({ metadata, availableMetrics }) +
        BATCH_CONTROL_BYTES,
      0,
    )
  );
}
export function observation(
  row: Total,
  m: QuestionMetric,
  type: number,
  team: string,
  season: number,
) {
  const scope = row.scopes.find(
    (s) => s.seasonType === type && s.scopeTeam === team,
  );
  if (!scope || m.source === "enrichment") return null;
  const s = resolveScope(row, scope);
  const valueOf = (key: string) => {
    const code = codes(m.category, key);
    return (
      s.metrics.find((f) => f.c === code.category && f.k === code.key)?.v ??
      null
    );
  };
  let value = valueOf(m.observedKey);
  if (value === null) return null;
  let qualified = true;
  if (m.denominator) {
    const denominator = valueOf(m.denominator);
    if (
      denominator === null ||
      denominator <= 0 ||
      ![m.observedKey, m.denominator].every((key) =>
        s.completeKeys.includes(completeCode(`${m.category}/${key}`)),
      )
    )
      return null;
    value = (value / denominator) * (m.multiplier ?? 1);
    qualified = denominator >= (m.minimumSamples ?? 1);
  }
  if (!Number.isFinite(value)) throw new Error("NONFINITE_STATISTIC");
  return {
    playerId: row.playerId,
    name: row.name,
    position: row.position,
    team: team || row.team,
    season,
    value,
    perGame: s.games ? value / s.games : null,
    qualified,
  };
}
export function metricAvailability(
  objects: ContentObject[],
  season: number,
): string[] {
  const available = new Set<string>();
  for (const object of objects) {
    if (object.data.kind !== "totals") continue;
    for (const row of object.data.items)
      for (const scope of row.scopes)
        for (const metric of QUESTION_METRICS) {
          const key = `${metric.key}/${scope.seasonType}`;
          if (
            !available.has(key) &&
            observation(row, metric, scope.seasonType, scope.scopeTeam, season)
          )
            available.add(key);
        }
  }
  return [...available].sort();
}
export const estimate = v.object({
  objects: v.number(),
  changedObjects: v.number(),
  reusedObjects: v.number(),
  removedObjects: v.number(),
  jsonBytes: v.number(),
  nativeIndexBytes: v.number(),
  writeBytes: v.number(),
  seasonPeakBytes: v.number(),
  globalPeakBytes: v.number(),
});
export const refreshResult = v.object({
  season: v.number(),
  generation: v.union(v.id("footballGenerations"), v.null()),
  outcome: v.union(
    v.literal("noop"),
    v.literal("planned"),
    v.literal("published"),
  ),
  fingerprint: v.string(),
  estimate,
  admitted: v.boolean(),
  violations: v.array(v.string()),
  playDetailRetained: v.boolean(),
});
export const retention = v.object({
  currentSeason: v.number(),
  completedSeasons: v.number(),
});
export type Retention = Infer<typeof retention>;
export function retainPlays(season: number, policy: Retention): boolean {
  if (
    !Number.isInteger(policy.currentSeason) ||
    policy.currentSeason < 1920 ||
    policy.currentSeason > 2200 ||
    !Number.isSafeInteger(policy.completedSeasons) ||
    policy.completedSeasons < 0
  )
    throw new Error("INVALID_RETENTION");
  return (
    season <= policy.currentSeason &&
    season >= policy.currentSeason - policy.completedSeasons
  );
}
export function defaultRetention(now = new Date()): Retention {
  const currentSeason = now.getUTCFullYear() - (now.getUTCMonth() < 2 ? 1 : 0);
  return { currentSeason, completedSeasons: currentSeason - 1920 };
}
