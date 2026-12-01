/** Keeps the cross-season typeahead index current.
 *
 * `syncSeason` reads one published season (an NFL snapshot or a college
 * generation), turns it into per-entity contributions and applies them shard
 * by shard. Each shard transaction verifies that the season still points at
 * the generation it was read from, so a superseded sync can never overwrite a
 * newer one. Entities a republished season no longer contains lose that
 * season; an entity whose last season disappears is deleted with its keys.
 *
 * Publication schedules it (nflverse/checkpoint.activate, cfb/store.publish);
 * scripts/convex/search-backfill.ts runs it over existing seasons. Rerunning is
 * idempotent: unchanged contributions write nothing. */
import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { activeSeason, Snapshot } from "../read";
import * as c from "../compact";
import {
  allowedImage,
  deriveEntry,
  entityShard,
  league as leagueValidator,
  memberKey,
  parseMemberKey,
  production,
  SEARCH_SHARDS,
  shardEntity,
  withContribution,
  MAX_KEYS,
  type Contribution,
  type ShardEntity,
} from "./model";
import type { SearchKind, SearchLeague } from "../../src/lib/football/search";

/** Bump when derived entry fields change so a backfill rewrites every entry. */
export const SEARCH_MODEL_VERSION = 1;
/** NFL directory shards read per extraction query (of c.SHARDS). */
const NFL_BUCKETS = 32;
const COLLEGE_PAGE = 1000;
/** Entities per transaction; whole shards are combined up to this. Measured on
 * dev, a first write costs ~5 ms per entity (entry plus prefix keys), so 64
 * keeps a transaction near a third of a second. */
const APPLY_ENTITIES = 64;

async function activeGeneration(
  ctx: QueryCtx,
  league: SearchLeague,
  season: number,
): Promise<string | null> {
  if (league === "nfl") {
    const pointer = await ctx.db
      .query("footballSeasons")
      .withIndex("by_season", (q) => q.eq("season", season))
      .unique();
    return pointer?.active ?? null;
  }
  const pointer = await ctx.db
    .query("cfbSeasons")
    .withIndex("by_season", (q) => q.eq("season", season))
    .unique();
  return pointer?.active ?? null;
}

const extracted = v.object({
  stale: v.boolean(),
  entities: v.array(shardEntity),
  next: v.union(v.string(), v.null()),
});
const placeholder = (name: string) => /\(source team\)$/.test(name);

/** One page of an NFL season: players from `NFL_BUCKETS` directory shards, and
 * the season's named franchises on the first page. Player teams arrive as ids
 * and are resolved by the caller against the first page's teams. */
export const nflPage = internalQuery({
  args: { season: v.number(), generation: v.string(), from: v.number() },
  returns: extracted.extend({
    teams: v.array(v.object({ id: v.string(), name: v.string(), abbreviation: v.string() })),
  }),
  handler: async (ctx, { season, generation, from }) => {
    const empty = { stale: true, entities: [], next: null, teams: [] };
    if (!Number.isInteger(from) || from < 0 || from >= c.SHARDS) throw new Error("INVALID_PAGE");
    const ref = await activeSeason(ctx, season);
    if (!ref || ref._id !== generation) return empty;
    const reader = new Snapshot(ctx, ref);
    const entities: ShardEntity[] = [];
    const teams: { id: string; name: string; abbreviation: string }[] = [];
    if (from === 0)
      for (const { team } of await reader.teams()) {
        const abbreviation = team.abbreviation ?? team.id;
        teams.push({
          id: team.id,
          name: placeholder(team.name) ? abbreviation : team.name,
          abbreviation,
        });
        if (placeholder(team.name)) continue;
        entities.push({
          kind: "team",
          id: team.id,
          contribution: {
            season,
            name: team.name,
            aliases: [team.abbreviation].filter((a): a is string => !!a),
            team: null,
            group: team.division ?? team.conference,
            level: null,
            image: allowedImage(team.logo),
            games: 0,
            production: 0,
          },
        });
      }
    const end = Math.min(from + NFL_BUCKETS, c.SHARDS);
    for (let bucket = from; bucket < end; bucket++)
      for (const page of await reader.pages(`directory/players/${bucket}`)) {
        if (page.kind !== "players") throw new Error("INVALID_PLAYER_PAGE");
        for (const player of page.items) {
          const facts = new Map(
            c.expand(player.summaryMetrics ?? []).map((m) => [m.key, m.value] as const),
          );
          entities.push({
            kind: "player",
            id: player.id,
            contribution: {
              season,
              name: player.name,
              aliases: [],
              // Resolved to the team's display name by the action.
              team: player.team,
              group: player.position || null,
              level: null,
              image: allowedImage(player.headshot),
              games: player.games ?? 0,
              production: production({
                passingYards: player.passingYards,
                rushingYards: player.rushingYards,
                receivingYards: player.receivingYards,
                tackles: facts.get("soloTackles"),
                sacks: facts.get("sacks"),
                interceptions: facts.get("defensiveInterceptions"),
              }),
            },
          });
        }
      }
    return {
      stale: false,
      entities,
      next: end < c.SHARDS ? String(end) : null,
      teams,
    };
  },
});

/** One page of a college generation: players in id order, teams on the first. */
export const collegePage = internalQuery({
  args: {
    season: v.number(),
    generation: v.string(),
    cursor: v.union(v.string(), v.null()),
  },
  returns: extracted,
  handler: async (ctx, { season, generation, cursor }) => {
    const active = await activeGeneration(ctx, "college", season);
    if (active !== generation) return { stale: true, entities: [], next: null };
    const id = active as Id<"cfbGenerations">;
    const entities: ShardEntity[] = [];
    if (cursor === null) {
      const teams = await ctx.db
        .query("cfbTeams")
        .withIndex("by_generation_and_team", (q) => q.eq("generation", id))
        .take(1000);
      for (const team of teams)
        entities.push({
          kind: "team",
          id: team.teamId,
          contribution: {
            season,
            name: team.name,
            aliases: [team.mascot ? `${team.name} ${team.mascot}` : null, team.abbreviation].filter(
              (a): a is string => !!a,
            ),
            team: null,
            group: team.conference,
            level: team.subdivision.toUpperCase(),
            image: allowedImage(team.logo),
            games: team.games,
            production: 0,
          },
        });
    }
    const page = await ctx.db
      .query("cfbPlayers")
      .withIndex("by_generation_and_player", (q) => q.eq("generation", id))
      .paginate({ cursor, numItems: COLLEGE_PAGE });
    for (const player of page.page)
      entities.push({
        kind: "player",
        id: player.playerId,
        contribution: {
          season,
          name: player.name,
          aliases: [],
          team: player.team,
          group: player.position,
          level: null,
          image: allowedImage(player.headshot),
          games: player.games,
          production: production({
            passingYards: player.stats.passing?.yds,
            rushingYards: player.stats.rushing?.yds,
            receivingYards: player.stats.receiving?.yds,
            tackles: player.stats.defense?.tackles,
            sacks: player.stats.defense?.sacks,
            interceptions: player.stats.interceptions?.int,
            points: player.stats.kicking?.pts,
          }),
        },
      });
    return {
      stale: false,
      entities,
      next: page.isDone ? null : page.continueCursor,
    };
  },
});

type Counts = {
  inserted: number;
  updated: number;
  unchanged: number;
  retired: number;
  deleted: number;
};
const counts = v.object({
  inserted: v.number(),
  updated: v.number(),
  unchanged: v.number(),
  retired: v.number(),
  deleted: v.number(),
});
const zero = (): Counts => ({
  inserted: 0,
  updated: 0,
  unchanged: 0,
  retired: 0,
  deleted: 0,
});

async function entryFor(ctx: QueryCtx, league: SearchLeague, kind: SearchKind, id: string) {
  return ctx.db
    .query("searchEntries")
    .withIndex("by_entity", (q) => q.eq("league", league).eq("kind", kind).eq("entityId", id))
    .unique();
}
async function removeEntry(ctx: MutationCtx, entry: Doc<"searchEntries">) {
  const keys = await ctx.db
    .query("searchKeys")
    .withIndex("by_entry", (q) => q.eq("entry", entry._id))
    .take(MAX_KEYS * 2);
  for (const key of keys) await ctx.db.delete("searchKeys", key._id);
  await ctx.db.delete("searchEntries", entry._id);
}
/** Write an entry's derived fields and reconcile its prefix keys in place. */
async function writeEntry(
  ctx: MutationCtx,
  league: SearchLeague,
  kind: SearchKind,
  id: string,
  existing: Doc<"searchEntries"> | null,
  seasons: Contribution[],
) {
  const d = deriveEntry(league, kind, seasons);
  const display = {
    name: d.name,
    aliases: d.aliases,
    detail: d.detail,
    image: d.image,
    score: d.score,
  };
  const fields = {
    league,
    kind,
    entityId: id,
    ...display,
    text: d.text,
    first: d.first,
    last: d.last,
    seasons,
    version: SEARCH_MODEL_VERSION,
  };
  let entry: Id<"searchEntries">;
  if (existing) {
    entry = existing._id;
    await ctx.db.replace("searchEntries", entry, fields);
  } else entry = await ctx.db.insert("searchEntries", fields);
  const rows = await ctx.db
    .query("searchKeys")
    .withIndex("by_entry", (q) => q.eq("entry", entry))
    .take(MAX_KEYS * 2);
  const wanted = new Set(d.keys);
  const same = (row: Doc<"searchKeys">) =>
    row.score === display.score &&
    row.name === display.name &&
    row.detail === display.detail &&
    row.image === display.image &&
    row.aliases.length === display.aliases.length &&
    row.aliases.every((alias, i) => alias === display.aliases[i]);
  for (const row of rows) {
    if (!wanted.has(row.key)) await ctx.db.delete("searchKeys", row._id);
    else {
      wanted.delete(row.key);
      if (!same(row))
        await ctx.db.replace("searchKeys", row._id, {
          league,
          key: row.key,
          entry,
          kind,
          entityId: id,
          ...display,
        });
    }
  }
  for (const key of wanted)
    await ctx.db.insert("searchKeys", {
      league,
      key,
      entry,
      kind,
      entityId: id,
      ...display,
    });
}

/** Apply one or more shards of a season. No-op (stale) unless the season still
 * points at `generation`. */
export const applyShards = internalMutation({
  args: {
    league: leagueValidator,
    season: v.number(),
    generation: v.string(),
    shards: v.array(v.object({ shard: v.number(), entities: v.array(shardEntity) })),
  },
  returns: v.object({ stale: v.boolean(), counts }),
  handler: async (ctx, { league, season, generation, shards }) => {
    const total = zero();
    if ((await activeGeneration(ctx, league, season)) !== generation)
      return { stale: true, counts: total };
    for (const { shard, entities } of shards) {
      if (!Number.isInteger(shard) || shard < 0 || shard >= SEARCH_SHARDS)
        throw new Error("INVALID_SEARCH_SHARD");
      const members = await ctx.db
        .query("searchMembers")
        .withIndex("by_league_season_shard", (q) =>
          q.eq("league", league).eq("season", season).eq("shard", shard),
        )
        .unique();
      const next = new Set<string>();
      for (const entity of entities) {
        if (entity.contribution.season !== season || entityShard(entity.kind, entity.id) !== shard)
          throw new Error("SEARCH_ENTITY_OUT_OF_SHARD");
        const key = memberKey(entity.kind, entity.id);
        if (next.has(key)) throw new Error("DUPLICATE_SEARCH_ENTITY");
        next.add(key);
        const existing = await entryFor(ctx, league, entity.kind, entity.id);
        const seasons = withContribution(existing?.seasons ?? [], entity.contribution);
        if (!seasons && existing?.version === SEARCH_MODEL_VERSION) {
          total.unchanged++;
          continue;
        }
        await writeEntry(
          ctx,
          league,
          entity.kind,
          entity.id,
          existing,
          seasons ?? existing!.seasons,
        );
        if (existing) total.updated++;
        else total.inserted++;
      }
      for (const key of members?.members ?? []) {
        if (next.has(key)) continue;
        const { kind, id } = parseMemberKey(key);
        const existing = await entryFor(ctx, league, kind, id);
        if (!existing) continue;
        const seasons = existing.seasons.filter((s) => s.season !== season);
        if (seasons.length === existing.seasons.length) continue;
        total.retired++;
        if (!seasons.length) {
          await removeEntry(ctx, existing);
          total.deleted++;
        } else await writeEntry(ctx, league, kind, id, existing, seasons);
      }
      const list = [...next].sort();
      if (members && !list.length) await ctx.db.delete("searchMembers", members._id);
      else if (members) await ctx.db.patch("searchMembers", members._id, { members: list });
      else if (list.length)
        await ctx.db.insert("searchMembers", {
          league,
          season,
          shard,
          members: list,
        });
    }
    return { stale: false, counts: total };
  },
});

export const generation = internalQuery({
  args: { league: leagueValidator, season: v.number() },
  returns: v.union(v.string(), v.null()),
  handler: (ctx, { league, season }) => activeGeneration(ctx, league, season),
});

const syncResult = v.object({
  league: leagueValidator,
  season: v.number(),
  outcome: v.union(
    v.literal("synced"),
    v.literal("planned"),
    v.literal("stale"),
    v.literal("missing"),
  ),
  generation: v.union(v.string(), v.null()),
  entities: v.number(),
  players: v.number(),
  teams: v.number(),
  transactions: v.number(),
  counts,
  ms: v.number(),
});

/** How many entities each shard of a season held at its last sync. Applying a
 * shard retires every prior member it no longer lists, so a transaction's work
 * is bounded by these as well as by the incoming members. */
export const memberCounts = internalQuery({
  args: { league: leagueValidator, season: v.number() },
  returns: v.array(v.number()),
  handler: async (ctx, { league, season }) => {
    const counts = Array.from({ length: SEARCH_SHARDS }, () => 0);
    const rows = await ctx.db
      .query("searchMembers")
      .withIndex("by_league_season_shard", (q) => q.eq("league", league).eq("season", season))
      .take(SEARCH_SHARDS + 1);
    for (const row of rows)
      if (row.shard >= 0 && row.shard < SEARCH_SHARDS) counts[row.shard] = row.members.length;
    return counts;
  },
});

/** Extract a published season and apply it shard by shard. */
export const syncSeason = internalAction({
  args: {
    league: leagueValidator,
    season: v.number(),
    dryRun: v.optional(v.boolean()),
  },
  returns: syncResult,
  handler: async (ctx, { league, season, dryRun }) => {
    const started = Date.now();
    const result = {
      league,
      season,
      generation: null as string | null,
      entities: 0,
      players: 0,
      teams: 0,
      transactions: 0,
      counts: zero(),
    };
    const generation = await ctx.runQuery(internal.search.sync.generation, {
      league,
      season,
    });
    if (!generation)
      return {
        ...result,
        outcome: "missing" as const,
        ms: Date.now() - started,
      };
    result.generation = generation;
    const stale = () => ({
      ...result,
      outcome: "stale" as const,
      ms: Date.now() - started,
    });
    const entities: ShardEntity[] = [];
    if (league === "nfl") {
      const teamNames = new Map<string, string>();
      let from: string | null = "0";
      while (from !== null) {
        const page: {
          stale: boolean;
          entities: ShardEntity[];
          next: string | null;
          teams: { id: string; name: string }[];
        } = await ctx.runQuery(internal.search.sync.nflPage, {
          season,
          generation,
          from: Number(from),
        });
        if (page.stale) return stale();
        for (const team of page.teams) teamNames.set(team.id, team.name);
        entities.push(...page.entities);
        from = page.next;
      }
      for (const entity of entities)
        if (entity.kind === "player" && entity.contribution.team !== null)
          entity.contribution.team =
            teamNames.get(entity.contribution.team) ?? entity.contribution.team;
    } else {
      let cursor: string | null = null;
      do {
        const page: {
          stale: boolean;
          entities: ShardEntity[];
          next: string | null;
        } = await ctx.runQuery(internal.search.sync.collegePage, {
          season,
          generation,
          cursor,
        });
        if (page.stale) return stale();
        entities.push(...page.entities);
        cursor = page.next;
      } while (cursor !== null);
    }
    const shards = Array.from({ length: SEARCH_SHARDS }, () => [] as ShardEntity[]);
    const seen = new Set<string>();
    for (const entity of entities) {
      // A player listed twice in one season keeps the first (directory) row.
      const key = memberKey(entity.kind, entity.id);
      if (seen.has(key)) continue;
      seen.add(key);
      shards[entityShard(entity.kind, entity.id)].push(entity);
      result[entity.kind === "player" ? "players" : "teams"]++;
    }
    result.entities = seen.size;
    // Every shard is applied, empty ones too: they retire departed members.
    // A shard's work is its incoming members plus the prior members it may
    // retire, so a season that drops many entities still splits into bounded
    // transactions.
    const prior = await ctx.runQuery(internal.search.sync.memberCounts, {
      league,
      season,
    });
    const groups: { shard: number; entities: ShardEntity[] }[][] = [[]];
    let size = 0;
    for (const [shard, members] of shards.entries()) {
      const work = members.length + (prior[shard] ?? 0);
      if (size && size + work > APPLY_ENTITIES) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1)!.push({ shard, entities: members });
      size += work;
    }
    result.transactions = groups.length;
    if (dryRun)
      return {
        ...result,
        outcome: "planned" as const,
        ms: Date.now() - started,
      };
    for (const group of groups) {
      const applied = await ctx.runMutation(internal.search.sync.applyShards, {
        league,
        season,
        generation,
        shards: group,
      });
      if (applied.stale) return stale();
      for (const key of Object.keys(applied.counts) as (keyof Counts)[])
        result.counts[key] += applied.counts[key];
    }
    return { ...result, outcome: "synced" as const, ms: Date.now() - started };
  },
});

/** Operator view of one season's index membership. */
export const status = internalQuery({
  args: { league: leagueValidator, season: v.number() },
  returns: v.object({
    league: leagueValidator,
    season: v.number(),
    generation: v.union(v.string(), v.null()),
    shards: v.number(),
    members: v.number(),
  }),
  handler: async (ctx, { league, season }) => {
    const rows = await ctx.db
      .query("searchMembers")
      .withIndex("by_league_season_shard", (q) => q.eq("league", league).eq("season", season))
      .take(SEARCH_SHARDS + 1);
    return {
      league,
      season,
      generation: await activeGeneration(ctx, league, season),
      shards: rows.length,
      members: rows.reduce((sum, row) => sum + row.members.length, 0),
    };
  },
});

/** Published seasons per league, newest first, for the backfill operator. */
export const seasons = internalQuery({
  args: { league: leagueValidator },
  returns: v.array(v.number()),
  handler: async (ctx, { league }) => {
    const rows =
      league === "nfl"
        ? await ctx.db.query("footballSeasons").withIndex("by_season").order("desc").take(300)
        : await ctx.db.query("cfbSeasons").withIndex("by_season").order("desc").take(300);
    return rows.flatMap((row) => (row.active ? [row.season] : []));
  },
});
