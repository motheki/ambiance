import type { SeasonProjection } from "./model";
import { compactName } from "../../src/lib/convex-model";
import * as c from "../compact";
import { bytes, digest } from "../native";
import { estimatedStoredContentBytes } from "../content_codec";
import { createPlayerBloom } from "../player_bloom";

/** Typed deterministic content plan. Default is pure; the action may transfer
 * ownership with releaseInput to discard expanded DTO graphs as they are packed. */
export async function compactProjection(
  p: SeasonProjection,
  playDetailRetained: boolean,
  releaseInput = false,
  hash: typeof digest = (value) => digest(c.canonical(value)),
) {
  if (!p.players.length && !p.games.length)
    throw new Error("EMPTY_SEASON_PROJECTION");
  const objects: c.ContentObject[] = [];
  let jsonBytes = 0,
    nativeIndexBytes = 0;
  const keys = new Set<string>();
  // Immutable metric DTOs are shared by the production model. Preserve that
  // sharing in the compact plan instead of re-expanding one fact per appearance.
  const packed = new WeakMap<
    Parameters<typeof c.facts>[0][number],
    ReturnType<typeof c.facts>[number]
  >();
  function facts(metrics: Parameters<typeof c.facts>[0]) {
    return metrics.map((metric) => {
      let fact = packed.get(metric);
      if (!fact) {
        fact = Object.freeze(c.facts([metric])[0]);
        packed.set(metric, fact);
      }
      return fact;
    });
  }
  function packPlayer(player: Parameters<typeof c.packPlayer>[0]) {
    const { summaryMetrics, ...rest } = player;
    return {
      ...rest,
      ...(summaryMetrics ? { summaryMetrics: facts(summaryMetrics) } : {}),
    };
  }
  async function add(key: string, data: c.Content): Promise<string> {
    if (key.length > 256) throw new Error("CONTENT_KEY_TOO_LONG");
    if (keys.has(key)) throw new Error(`DUPLICATE_CONTENT_KEY:${key}`);
    keys.add(key);
    if (c.children(data).length > c.MAX_BATCH_REFERENCES)
      throw new Error(`NATIVE_REFERENCE_LIMIT:${key}`);
    const object = {
      key,
      data,
      hash: await c.contentHash(key, data),
    };
    const size = bytes(object);
    if (size + 512 > c.MAX_DOCUMENT_BYTES)
      throw new Error(`NATIVE_DOCUMENT_TOO_LARGE:${key}`);
    // Content is immutable after insertion; reuse the validation measurement
    // instead of serializing the entire plan again just to sum its byte count.
    jsonBytes += size;
    nativeIndexBytes += estimatedStoredContentBytes(object);
    objects.push(object);
    if (objects.length > 30_000) throw new Error("OBJECT_LIMIT");
    return object.hash;
  }
  async function pages<T>(
    key: string,
    items: T[],
    make: (items: T[], start: number) => c.Content,
    max = 50,
  ) {
    const hashes: string[] = [];
    for (let start = 0; start < items.length;) {
      let end = Math.min(start + max, items.length);
      while (
        end > start + 1 &&
        bytes(make(items.slice(start, end), start)) > 48_000
      )
        end--;
      hashes.push(
        await add(
          `${key}/${hashes.length}`,
          make(items.slice(start, end), start),
        ),
      );
      start = end;
    }
    return hashes;
  }
  async function list<T>(
    key: string,
    items: T[],
    make: (items: T[]) => c.Content,
  ) {
    const hashes = await pages(key, items, make);
    await add(key, { kind: "list", pages: hashes, count: items.length });
  }
  const details = new Map(p.details.map((d) => [d.playerId, d.detail]));
  const detailBuckets = Array.from(
    { length: c.DETAIL_SHARDS },
    () => [] as Extract<c.Content, { kind: "player" }>[],
  );
  const detailIds = new Set<string>();
  for (const player of p.players) {
    if (detailIds.has(player.id)) throw new Error("DUPLICATE_PLAYER_ID");
    detailIds.add(player.id);
    const detail = details.get(player.id);
    if (!detail) throw new Error("MISSING_PLAYER_DETAIL");
    detailBuckets[c.detailShard(player.id)].push({
      kind: "player",
      player: packPlayer(player),
      metrics: facts(detail.metrics),
      gameIds: detail.games.map((g) => g.id),
    });
  }
  details.clear();
  // Capture exactly the detail IDs before releaseInput clears p.players. Totals
  // are projected from the same player set, so negatives can skip their pages too.
  const playerBloom = createPlayerBloom(detailIds);
  detailIds.clear();
  // Stable ID-bit partitions, not ordinal pages. An insertion can only change
  // its leaf and ancestor path; unrelated leaves retain their content addresses.
  // Split decoded logical size, NEVER compressed size (no giant decoded docs).
  async function detailPage(
    key: string,
    items: (typeof detailBuckets)[number],
    depth = 0,
  ): Promise<string> {
    const data = { kind: "details" as const, items };
    if (bytes(data) <= 48_000) return add(key, data);
    if (depth >= c.MAX_DETAIL_DEPTH || items.length < 2)
      throw new Error(`DETAIL_PARTITION_TOO_LARGE:${key}`);
    const pages: (string | null)[] = [];
    for (const bit of [0, 1]) {
      const children = items.filter(
        (row) => c.detailBranch(row.player.id, depth) === bit,
      );
      pages.push(
        children.length
          ? await detailPage(`${key}/${bit}`, children, depth + 1)
          : null,
      );
    }
    return add(key, { kind: "detailIndex", pages });
  }
  for (const [bucket, items] of detailBuckets.entries()) {
    items.sort((a, b) => a.player.id.localeCompare(b.player.id));
    if (items.length) await detailPage(`details/${bucket}`, items);
    detailBuckets[bucket] = [];
  }
  if (releaseInput) {
    p.details = [];
    p.names = [];
    p.statistics = {};
  }
  // Stable ID shards prevent a changed/inserting player from shifting every page.
  for (let bucket = 0; bucket < c.SHARDS; bucket++) {
    const players = p.players
      .filter((p) => c.shard(p.id) === bucket)
      .sort((a, b) => a.id.localeCompare(b.id));
    if (players.length)
      await list(
        `directory/players/${bucket}`,
        players.map(packPlayer),
        (items) => ({ kind: "players", items }),
      );
  }
  await list(
    "directory/games",
    p.games.map((g) => g.game),
    (items) => ({ kind: "games", items }),
  );
  for (const profile of p.teams) {
    const roster = await pages(
      `roster/${profile.team.id}`,
      profile.players.map(packPlayer),
      (items) => ({ kind: "players", items }),
    );
    await add(`t/${profile.team.id}`, {
      kind: "team",
      team: profile.team,
      metrics: facts(profile.metrics),
      roster,
      gameIds: profile.games.map((g) => g.id),
    });
    if (releaseInput) profile.players = [];
  }
  for (const profile of p.games) {
    const appearances = await pages(
      `box/${profile.game.id}`,
      profile.playerStats.map((s) => ({
        playerId: s.player.id,
        team: s.player.team,
        metrics: facts(s.metrics),
      })),
      (items) => ({ kind: "appearances", items }),
    );
    const plays = playDetailRetained ? profile.plays : [];
    const chunks = await pages(
      `plays/${profile.game.id}`,
      plays,
      (plays, start) => ({
        kind: "plays",
        gameId: profile.game.id,
        start,
        plays,
      }),
    );
    await add(`g/${profile.game.id}`, {
      kind: "game",
      game: profile.game,
      appearances,
      teamStats: profile.teamStats.map((s) => ({
        teamId: s.teamId,
        metrics: facts(s.metrics),
      })),
      chunks: chunks.map((hash) => {
        const d = objects.find((o) => o.hash === hash)!.data;
        if (d.kind !== "plays") throw new Error("INVALID_PLAY_CHUNK");
        return { hash, start: d.start, count: d.plays.length };
      }),
      playCount: plays.length,
      playDetailAvailable: playDetailRetained && plays.length > 0,
    });
    if (releaseInput) {
      profile.playerStats = [];
      profile.teamStats = [];
      profile.plays = [];
    }
  }
  if (releaseInput) p.games = [];
  const byPlayer = new Map<string, typeof p.aggregates>();
  for (const a of p.aggregates) {
    const rows = byPlayer.get(a.playerId) ?? [];
    rows.push(a);
    byPlayer.set(a.playerId, rows);
  }
  const totals = p.players.flatMap((player) => {
    const aggregates = byPlayer.get(player.id);
    return aggregates
      ? [
          {
            playerId: player.id,
            name: player.name,
            position: player.position,
            team:
              p.teams.find((t) => t.team.id === player.team)?.team
                .abbreviation ?? null,
            scopes: aggregates.map(
              ({ seasonType, scopeTeam, games, metrics, completeKeys }) => ({
                seasonType,
                scopeTeam,
                games,
                metrics: facts(metrics),
                completeKeys: completeKeys.map(c.completeCode),
              }),
            ),
          },
        ]
      : [];
  });
  byPlayer.clear();
  if (releaseInput) p.aggregates = [];
  // A one-team season's all/team scopes share the same facts. Retain distinct
  // scope identities without storing their identical additive values twice.
  for (const row of totals) {
    const unique: c.Scope[] = [];
    for (const scope of row.scopes) {
      const sameAs = unique.findIndex(
        (other) =>
          other.sameAs === undefined &&
          other.seasonType === scope.seasonType &&
          other.games === scope.games &&
          JSON.stringify(other.metrics) === JSON.stringify(scope.metrics) &&
          JSON.stringify(other.completeKeys) ===
            JSON.stringify(scope.completeKeys),
      );
      unique.push(
        sameAs < 0
          ? scope
          : { ...scope, metrics: [], completeKeys: [], sameAs },
      );
    }
    row.scopes = unique;
  }
  // Canonical totals exist once, not one row per metric/scope. Buckets subdivide
  // by player ID if a real season exceeds the document ceiling.
  for (let bucket = 0; bucket < c.SHARDS; bucket++) {
    const rows = totals
      .filter((p) => c.shard(p.playerId) === bucket)
      .sort((a, b) => a.playerId.localeCompare(b.playerId));
    if (rows.length)
      await list(`totals/${bucket}`, rows, (items) => ({
        kind: "totals",
        items,
      }));
    const aliases = p.aliases
      .filter((a) => c.shard(`${a.kind}/${a.alias}`) === bucket)
      .sort((a, b) =>
        `${a.kind}/${a.alias}`.localeCompare(`${b.kind}/${b.alias}`),
      );
    if (aliases.length)
      await add(`aliases/${bucket}`, { kind: "aliases", items: aliases });
  }
  // Private observations retain dataset + ordinal identity, never public totals.
  // Player and team source arrays may contain the same ordinal; don't collide.
  for (const row of p.unattributed)
    await add(`unattributed/${row.sourceDataset}/${row.sourceRowOrdinal}`, {
      kind: "unattributed",
      ...row,
      metrics: facts(row.metrics),
    });
  if (releaseInput) p.unattributed = [];
  const searchItems: c.SearchItem[] = [];
  const groups = new Map<string, c.SearchItem[]>();
  function group(key: string, row: c.SearchItem) {
    const items = groups.get(key) ?? [];
    items.push(row);
    groups.set(key, items);
  }
  for (const player of p.players) {
    const item: c.SearchItem = {
      id: player.id,
      name: player.name,
      folded: player.name
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .toLowerCase(),
      compact: compactName(player.name),
      team: player.team,
      position: player.position,
      games: player.games,
      production: Math.max(
        (player.passingYards ?? 0) / 25,
        (player.rushingYards ?? 0) / 10,
        (player.receivingYards ?? 0) / 10,
      ),
    };
    searchItems.push(item);
    for (const team of new Set(["", player.team ?? ""]))
      for (const position of new Set(["", player.position]))
        group(`browse/${team}/${position}`, item);
    const grams = new Set<string>();
    // Include 1/2-character postings too; common matches explicitly fail the
    // candidate cap instead of silently degrading substring semantics.
    for (const text of [item.compact, item.folded])
      for (let size = 1; size <= 3; size++)
        for (let i = 0; i <= text.length - size; i++)
          grams.add(text.slice(i, i + size));
    for (const gram of grams) group(`match/${gram}`, item);
  }
  if (releaseInput) p.players = [];
  const matches: { gram: string; ids: string[]; count: number }[] = [];
  for (const [key, rows] of [...groups].sort(([a], [b]) =>
    a.localeCompare(b),
  )) {
    rows.sort(searchOrder);
    if (key.startsWith("match/"))
      matches.push({
        gram: key.slice(6),
        ids: rows.length > 1000 ? [] : rows.map((r) => r.id),
        count: rows.length,
      });
    else
      await list(
        `search/${key}`,
        rows.map((r) => r.id),
        (ids) => ({ kind: "postings", ids }),
      );
  }
  groups.clear();
  for (let bucket = 0; bucket < c.SHARDS; bucket++) {
    const groups = matches.filter((m) => c.shard(m.gram) === bucket);
    if (groups.length)
      await add(`matches/${bucket}`, { kind: "matches", groups });
  }
  for (let bucket = 0; bucket < c.SHARDS; bucket++) {
    const items = searchItems.filter((p) => c.shard(p.id) === bucket);
    if (items.length) await add(`names/${bucket}`, { kind: "search", items });
  }
  for (const [i, receipt] of [...p.season.sources]
    .sort((a, b) => a.url.localeCompare(b.url))
    .entries()) {
    const { name, url, rows, license } = receipt;
    await add(`source/${i}`, {
      kind: "source",
      source: { name, url, rows, license },
    });
  }
  const entries = objects.map(({ key, hash }) => ({ key, hash }));
  const manifestPages: (string | null)[] = [];
  for (let bucket = 0; bucket < c.SHARDS; bucket++) {
    const rows = entries
      .filter((e) => c.shard(e.key) === bucket)
      .sort((a, b) => a.key.localeCompare(b.key));
    manifestPages.push(
      rows.length
        ? await add(`@index/${bucket}`, { kind: "index", entries: rows })
        : null,
    );
  }
  const root = await add("@root", {
    kind: "manifest",
    version: c.PROJECTION_VERSION,
    teamIds: p.teams.map((t) => t.team.id),
    pages: manifestPages,
    playerBloom,
  });
  const metadata = {
    ...p.season,
    coverage: p.season.coverage.map((coverage) => ({
      ...coverage,
      ...(!playDetailRetained ? { gamesWithPlays: 0 } : {}),
      playDetailAvailable: playDetailRetained,
    })),
  };
  const fingerprint = await hash({
    version: c.PROJECTION_VERSION,
    root,
    metadata,
    playDetailRetained,
  });
  return {
    objects,
    root,
    fingerprint,
    metadata,
    playDetailRetained,
    jsonBytes,
    nativeIndexBytes,
  };
}
export function searchOrder(a: c.SearchItem, b: c.SearchItem) {
  return (
    Number((b.games ?? 0) > 0) - Number((a.games ?? 0) > 0) ||
    b.production - a.production ||
    (b.games ?? -1) - (a.games ?? -1) ||
    a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
    a.id.localeCompare(b.id)
  );
}
