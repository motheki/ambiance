/** Builds a season's profile rows (see ./profile_rows) from its published
 * snapshot. Publication schedules `buildSeason` (checkpoint.activate); the
 * backfill operator (scripts/convex/search-backfill.ts --view profiles) runs it
 * over already-published seasons.
 *
 * The action reads the snapshot once in bounded pages, works out every row,
 * and writes only the rows whose digest differs from the last build. Each
 * write is fenced to the snapshot it read, and the catalog marks the season
 * only once every row is in place, so a reader never sees half a build. */
import { v, type Infer } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import * as c from "../compact";
import * as t from "../validators";
import { loadSeason, publishedGeneration, readMany, Snapshot } from "../read";
import { packJson, unpackJson } from "../pack";
import {
  encodeRow,
  flat,
  flatFacts,
  keyRow,
  PROFILE_VERSION,
  profileKind,
  rowKey,
  unpackRow,
  type DigestRow,
  type Flat,
  type ProfileKind,
  type RowOf,
  type StateRow,
} from "./profile_rows";
import { careerOf } from "./profile_read";

const generation = v.id("footballGenerations");
const at = { season: v.number(), generation };
type At = { season: number; generation: Id<"footballGenerations"> };

/** The snapshot a build is reading, or null once the season was republished. */
async function fenced(ctx: QueryCtx, { season, generation }: At) {
  if ((await publishedGeneration(ctx, season)) !== generation) return null;
  return new Snapshot(ctx, await loadSeason(ctx, { season, active: generation }));
}
const row = (ctx: QueryCtx, kind: ProfileKind, entityId: string, season: number) =>
  ctx.db
    .query("footballProfiles")
    .withIndex("by_entity", (q) => q.eq("kind", kind).eq("entityId", entityId).eq("season", season))
    .unique();

export const plan = internalQuery({
  args: at,
  returns: v.union(
    v.null(),
    v.object({
      /** The catalog already marks this snapshot's rows as built. */
      current: v.boolean(),
      /** Only projection 3 lists a season's players by shard. */
      supported: v.boolean(),
      teams: v.array(
        v.object({
          team: t.team,
          metrics: flatFacts,
          roster: v.array(v.string()),
          gameIds: v.array(v.string()),
        }),
      ),
      games: v.array(t.game),
      /** The digests of the last build, packed, and whether they still
       * describe what is stored. */
      digests: v.union(v.bytes(), v.null()),
      trusted: v.boolean(),
      /** Rows an interrupted build may have added beyond those digests. */
      pending: v.array(v.string()),
    }),
  ),
  handler: async (ctx, args) => {
    const reader = await fenced(ctx, args);
    if (!reader) return null;
    const catalog = await ctx.db.query("footballCatalog").first();
    const listed = catalog?.seasons.find((entry) => entry.season === args.season);
    const state = await row(ctx, "state", "", args.season);
    const built = state ? unpackRow<"state">(state) : null;
    const digests = await row(ctx, "digest", "", args.season);
    const supported = (await reader.projection()) === 3;
    return {
      current: listed?.active === args.generation && listed.profiles === PROFILE_VERSION,
      supported,
      teams: supported
        ? (await reader.teams()).map((team) => ({
            team: team.team,
            metrics: flat(team.metrics),
            roster: team.roster,
            gameIds: team.gameIds,
          }))
        : [],
      games: supported ? await reader.games() : [],
      digests: digests?.packed ?? null,
      trusted: built !== null && !built.dirty && built.version === PROFILE_VERSION,
      pending: built?.dirty ? (built.pending ?? []) : [],
    };
  },
});

/** Every player of some detail shards, with their regular-season totals. A
 * player's totals bucket is their detail shard modulo the shard count, so one
 * call reads both. */
export const players = internalQuery({
  args: { ...at, shards: v.array(v.number()) },
  returns: v.union(
    v.null(),
    v.array(
      v.object({
        player: c.compactPlayer,
        metrics: flatFacts,
        career: v.union(flatFacts, v.null()),
        gameIds: v.array(v.string()),
      }),
    ),
  ),
  handler: async (ctx, args) => {
    const reader = await fenced(ctx, args);
    if (!reader) return null;
    const result = [];
    for (const shard of args.shards) {
      if (!Number.isInteger(shard) || shard < 0 || shard >= c.DETAIL_SHARDS)
        throw new Error("INVALID_DETAIL_SHARD");
      // The first totals row of a player is the one a profile reads.
      const totals = new Map<string, c.Total>();
      for (let bucket = shard; bucket < c.SHARDS; bucket += c.DETAIL_SHARDS)
        for (const page of await reader.pages(`totals/${bucket}`))
          if (page.kind === "totals")
            for (const total of page.items)
              if (!totals.has(total.playerId)) totals.set(total.playerId, total);
      for (const detail of await reader.details(shard))
        result.push({
          player: detail.player,
          metrics: flat(detail.metrics),
          career: careerOf(totals.get(detail.player.id)),
          gameIds: detail.gameIds,
        });
    }
    return result;
  },
});

/** Some games with every line of their box scores. A page lists a player
 * once; where it does not, the first line is the one a profile shows. */
export const games = internalQuery({
  args: { ...at, gameIds: v.array(v.string()) },
  returns: v.union(
    v.null(),
    v.array(
      v.object({
        gameId: v.string(),
        game: v.union(t.game, v.null()),
        pages: v.array(v.array(v.object({ playerId: v.string(), metrics: flatFacts }))),
      }),
    ),
  ),
  handler: async (ctx, args) => {
    const reader = await fenced(ctx, args);
    if (!reader) return null;
    return readMany(args.gameIds, async (gameId) => {
      const game = await reader.game(gameId);
      if (!game) return { gameId, game: null, pages: [] };
      const pages = await readMany(game.appearances, (hash) => reader.hash(hash));
      return {
        gameId,
        game: game.game,
        pages: pages.map((page) => {
          if (page.kind !== "appearances") throw new Error("BROKEN_APPEARANCES");
          const seen = new Set<string>();
          return page.items.flatMap((item) => {
            if (seen.has(item.playerId)) return [];
            seen.add(item.playerId);
            return [{ playerId: item.playerId, metrics: flat(item.metrics) }];
          });
        }),
      };
    });
  },
});

async function upsert(
  ctx: MutationCtx,
  season: number,
  kind: ProfileKind,
  entityId: string,
  packed: ArrayBuffer,
) {
  const existing = await row(ctx, kind, entityId, season);
  if (existing) await ctx.db.patch("footballProfiles", existing._id, { packed });
  else await ctx.db.insert("footballProfiles", { kind, entityId, season, packed });
}
const state = (generation: string, pending?: string[]): StateRow => ({
  version: PROFILE_VERSION,
  generation,
  dirty: pending !== undefined,
  ...(pending ? { pending } : {}),
});

/** Mark the season's rows as being rewritten: until `finish`, the stored
 * digests no longer describe them. `adding` names the rows the digests do not
 * list, so a later build can remove them should this one never finish. */
export const begin = internalMutation({
  args: { ...at, adding: v.array(v.string()) },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    if ((await publishedGeneration(ctx, args.season)) !== args.generation) return false;
    await upsert(ctx, args.season, "state", "", packJson(state(args.generation, args.adding)));
    return true;
  },
});

export const put = internalMutation({
  args: {
    ...at,
    rows: v.array(v.object({ kind: profileKind, entityId: v.string(), packed: v.bytes() })),
    removed: v.array(v.object({ kind: profileKind, entityId: v.string() })),
  },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    if ((await publishedGeneration(ctx, args.season)) !== args.generation) return false;
    for (const { kind, entityId, packed } of args.rows)
      await upsert(ctx, args.season, kind, entityId, packed);
    for (const { kind, entityId } of args.removed) {
      const existing = await row(ctx, kind, entityId, args.season);
      if (existing) await ctx.db.delete("footballProfiles", existing._id);
    }
    return true;
  },
});

/** Record the digests of what is now stored and mark the season in the
 * catalog: from this transaction on, readers use the rows. */
export const finish = internalMutation({
  args: { ...at, digests: v.optional(v.bytes()) },
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const catalog = await ctx.db.query("footballCatalog").first();
    const listed = catalog?.seasons.find((entry) => entry.season === args.season);
    // Without a catalog entry no reader could be told the rows exist.
    if (!catalog || listed?.active !== args.generation) return false;
    if (args.digests) await upsert(ctx, args.season, "digest", "", args.digests);
    await upsert(ctx, args.season, "state", "", packJson(state(args.generation)));
    if (listed.profiles !== PROFILE_VERSION)
      await ctx.db.patch("footballCatalog", catalog._id, {
        seasons: catalog.seasons.map((entry) =>
          entry.season === args.season ? { ...entry, profiles: PROFILE_VERSION } : entry,
        ),
      });
    return true;
  },
});

export const buildResult = v.object({
  season: v.number(),
  outcome: v.union(
    v.literal("built"),
    v.literal("current"),
    v.literal("planned"),
    v.literal("stale"),
    v.literal("missing"),
    v.literal("unsupported"),
  ),
  generation: v.union(v.string(), v.null()),
  /** Rows the season has, and how many of them this build wrote or removed. */
  rows: v.number(),
  written: v.number(),
  removed: v.number(),
  ms: v.number(),
});

const SHARDS_PER_READ = 4;
const GAMES_PER_READ = 32;
const ROWS_PER_WRITE = 128;
const BYTES_PER_WRITE = 1024 ** 2;
type Encoded = ReturnType<typeof encodeRow>;

/** Build a season's profile rows. `force` rewrites every row even when the
 * catalog already marks them built. Stale when republished meanwhile. */
export const buildSeason = internalAction({
  args: {
    season: v.number(),
    dryRun: v.optional(v.boolean()),
    force: v.optional(v.boolean()),
  },
  returns: buildResult,
  handler: async (ctx, { season, dryRun, force }): Promise<Infer<typeof buildResult>> => {
    const started = Date.now();
    const result = { season, generation: null as string | null, rows: 0, written: 0, removed: 0 };
    const done = (outcome: Infer<typeof buildResult>["outcome"]) => ({
      ...result,
      outcome,
      ms: Date.now() - started,
    });
    const active = await ctx.runQuery(internal.nflverse.derived.activeGeneration, { season });
    if (!active) return done("missing");
    result.generation = active;
    const at = { season, generation: active };
    const planned = await ctx.runQuery(internal.nflverse.profiles.plan, at);
    if (!planned) return done("stale");
    if (!planned.supported) return done("unsupported");
    if (planned.current && !force) return done("current");

    const details = [];
    for (let shard = 0; shard < c.DETAIL_SHARDS; shard += SHARDS_PER_READ) {
      const page = await ctx.runQuery(internal.nflverse.profiles.players, {
        ...at,
        shards: Array.from({ length: SHARDS_PER_READ }, (_, i) => shard + i),
      });
      if (!page) return done("stale");
      details.push(...page);
    }
    // Each game is read once, whoever played in it.
    const wanted = [
      ...new Set([
        ...planned.teams.flatMap((team) => team.gameIds),
        ...details.flatMap((detail) => detail.gameIds),
      ]),
    ];
    const games = new Map<
      string,
      { game: (typeof planned.games)[number]; pages: Map<string, Flat>[] }
    >();
    for (let offset = 0; offset < wanted.length; offset += GAMES_PER_READ) {
      const page = await ctx.runQuery(internal.nflverse.profiles.games, {
        ...at,
        gameIds: wanted.slice(offset, offset + GAMES_PER_READ),
      });
      if (!page) return done("stale");
      for (const { gameId, game, pages } of page)
        if (game)
          games.set(gameId, {
            game,
            pages: pages.map((lines) => new Map(lines.map((l) => [l.playerId, l.metrics]))),
          });
    }

    const rows: Encoded[] = [];
    const add = <K extends ProfileKind>(kind: K, entityId: string, value: RowOf[K]) =>
      rows.push(encodeRow(kind, entityId, value));
    add("league", "", { teams: planned.teams.map((team) => team.team) });
    add("slate", "", { games: planned.games });
    for (const team of planned.teams) {
      add("team", team.team.id, { team: team.team, metrics: team.metrics });
      // A scheduled game the snapshot does not hold is left out, as a reader does.
      add("teamGames", team.team.id, {
        roster: team.roster,
        games: team.gameIds.flatMap((id) => games.get(id)?.game ?? []),
      });
    }
    for (const { player, metrics, career, gameIds } of details) {
      add("player", player.id, { player, metrics, career });
      if (gameIds.length)
        add("playerGames", player.id, {
          games: gameIds.map((id) => {
            const played = games.get(id);
            if (!played) throw new Error("BROKEN_GAME_LINK");
            return {
              game: played.game,
              stats: played.pages.flatMap((lines) => {
                const line = lines.get(player.id);
                return line ? [line] : [];
              }),
            };
          }),
        });
    }
    result.rows = rows.length;

    const before: DigestRow["rows"] = planned.digests
      ? unpackJson<DigestRow>(planned.digests).rows
      : {};
    const after: DigestRow["rows"] = {};
    for (const encoded of rows) after[rowKey(encoded.kind, encoded.entityId)] = encoded.digest;
    if (Object.keys(after).length !== rows.length) throw new Error("DUPLICATE_PROFILE_ROW");
    // Digests of an interrupted or older-format build say nothing of the rows
    // stored now, but their keys, with the rows that build was adding, still
    // name every row that may exist.
    const changed = rows.filter(
      (encoded) =>
        force ||
        !planned.trusted ||
        before[rowKey(encoded.kind, encoded.entityId)] !== encoded.digest,
    );
    const stored = [...new Set([...Object.keys(before), ...planned.pending])];
    const removed = stored.filter((key) => !Object.hasOwn(after, key)).map(keyRow);
    result.written = changed.length;
    result.removed = removed.length;
    if (dryRun) return done("planned");

    if (changed.length || removed.length) {
      const adding = [
        ...new Set([
          ...planned.pending,
          ...Object.keys(after).filter((key) => !Object.hasOwn(before, key)),
        ]),
      ];
      if (!(await ctx.runMutation(internal.nflverse.profiles.begin, { ...at, adding })))
        return done("stale");
      for (let offset = 0; offset < removed.length; offset += ROWS_PER_WRITE)
        if (
          !(await ctx.runMutation(internal.nflverse.profiles.put, {
            ...at,
            rows: [],
            removed: removed.slice(offset, offset + ROWS_PER_WRITE),
          }))
        )
          return done("stale");
      let batch: { kind: ProfileKind; entityId: string; packed: ArrayBuffer }[] = [];
      let size = 0;
      const flush = async () => {
        if (!batch.length) return true;
        const rows = batch;
        batch = [];
        size = 0;
        return ctx.runMutation(internal.nflverse.profiles.put, { ...at, rows, removed: [] });
      };
      for (const encoded of changed) {
        const packed = encoded.pack();
        if (
          batch.length >= ROWS_PER_WRITE ||
          (batch.length && size + packed.byteLength > BYTES_PER_WRITE)
        )
          if (!(await flush())) return done("stale");
        batch.push({ kind: encoded.kind, entityId: encoded.entityId, packed });
        size += packed.byteLength;
      }
      if (!(await flush())) return done("stale");
    }
    const finished = await ctx.runMutation(internal.nflverse.profiles.finish, {
      ...at,
      ...(changed.length || removed.length || !planned.digests
        ? { digests: packJson({ rows: after } satisfies DigestRow) }
        : {}),
    });
    return done(finished ? "built" : "stale");
  },
});
