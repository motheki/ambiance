/** Reading profile rows (see ./profile_rows), with the snapshot as the answer
 * for any season whose rows are not built for its active snapshot. Both paths
 * return the same shapes, so callers never know which one served a season. */
import type { Infer } from "convex/values";
import type { QueryCtx } from "../_generated/server";
import * as c from "../compact";
import type * as t from "../validators";
import {
  loadSeason,
  readMany,
  ReadBudget,
  Snapshot,
  type ActiveSeason,
  type SeasonPointer,
} from "../read";
import { MAX_SEASONS } from "../native";
import {
  flat,
  PROFILE_VERSION,
  unpackRow,
  type Flat,
  type PlayerGamesRow,
  type PlayerRow,
  type ProfileKind,
  type RowOf,
  type TeamGamesRow,
  type TeamRow,
} from "./profile_rows";

/** Whether a season's profile rows describe its active snapshot. */
export const built = (pointer: SeasonPointer) => pointer.profiles === PROFILE_VERSION;
/** A season's snapshot, opened on first use. */
export const lazySnapshot = (ctx: QueryCtx, pointer: SeasonPointer) => {
  let reader: Promise<Snapshot> | undefined;
  return () => (reader ??= loadSeason(ctx, pointer).then((ref) => new Snapshot(ctx, ref)));
};

export async function storedRow<K extends ProfileKind>(
  ctx: QueryCtx,
  kind: K,
  entityId: string,
  season: number,
): Promise<RowOf[K] | null> {
  const doc = await ctx.db
    .query("footballProfiles")
    .withIndex("by_entity", (q) => q.eq("kind", kind).eq("entityId", entityId).eq("season", season))
    .unique();
  return doc ? unpackRow<K>(doc) : null;
}
/** An entity's rows in every season whose rows are built. */
async function storedSeasons<K extends "player" | "team">(
  ctx: QueryCtx,
  catalog: readonly SeasonPointer[],
  kind: K,
  entityId: string,
): Promise<{ pointer: SeasonPointer; row: RowOf[K] }[]> {
  const current = new Map(catalog.filter(built).map((pointer) => [pointer.season, pointer]));
  if (!current.size) return [];
  const docs = await ctx.db
    .query("footballProfiles")
    .withIndex("by_entity", (q) => q.eq("kind", kind).eq("entityId", entityId))
    .take(MAX_SEASONS + 1);
  if (docs.length > MAX_SEASONS) throw new Error("SEASON_LIMIT");
  return docs.flatMap((doc) => {
    const pointer = current.get(doc.season);
    return pointer ? [{ pointer, row: unpackRow<K>(doc) }] : [];
  });
}
/** The snapshots to read for an entity among seasons without built rows: the
 * ones the typeahead index lists it in, plus the requested and the latest
 * season (a sync may trail a publication by a few seconds). Every one of them
 * when the index has no entry. */
async function unbuiltSeasons(
  ctx: QueryCtx,
  catalog: readonly SeasonPointer[],
  kind: "player" | "team",
  id: string,
  requested: number | undefined,
): Promise<ActiveSeason[]> {
  const pending = catalog.filter((pointer) => !built(pointer));
  if (!pending.length) return [];
  const entry = await ctx.db
    .query("searchEntries")
    .withIndex("by_entity", (q) => q.eq("league", "nfl").eq("kind", kind).eq("entityId", id))
    .unique();
  const wanted = entry && new Set([...entry.seasons.map((s) => s.season), catalog[0]?.season]);
  if (wanted && requested !== undefined) wanted.add(requested);
  return readMany(
    pending.filter((pointer) => !wanted || wanted.has(pointer.season)),
    (pointer) => loadSeason(ctx, pointer),
  );
}

/** A player's regular-season totals over every team, as stored in the totals. */
export function careerOf(total: c.Total | undefined): Flat | null {
  const scope = total?.scopes.find((s) => s.seasonType === 2 && s.scopeTeam === "");
  return total && scope ? flat(c.resolveScope(total, scope).metrics) : null;
}
/** A player's line in one game: the first line of each box-score page. */
export function linesOf(pages: readonly c.Content[], playerId: string): Flat[] {
  return pages.flatMap((page) => {
    if (page.kind !== "appearances") throw new Error("BROKEN_APPEARANCES");
    const line = page.items.find((item) => item.playerId === playerId);
    return line ? [flat(line.metrics)] : [];
  });
}
export async function livePlayer(reader: Snapshot, id: string) {
  const detail = await reader.player(id);
  if (!detail) return null;
  const row: PlayerRow = {
    player: detail.player,
    metrics: flat(detail.metrics),
    career: careerOf((await reader.totals(id))[0]),
  };
  return { row, gameIds: detail.gameIds };
}
export async function livePlayerGames(
  reader: Snapshot,
  id: string,
  gameIds: readonly string[],
): Promise<PlayerGamesRow["games"]> {
  return readMany(gameIds, async (gameId) => {
    const game = await reader.game(gameId);
    if (!game) throw new Error("BROKEN_GAME_LINK");
    const pages = await readMany(game.appearances, (hash) => reader.hash(hash));
    return { game: game.game, stats: linesOf(pages, id) };
  });
}

export type PlayerSeason = PlayerRow & {
  season: number;
  reader(): Promise<Snapshot>;
  games(): Promise<PlayerGamesRow["games"]>;
};
/** A player's seasons, newest first. */
export async function playerSeasons(
  ctx: QueryCtx,
  catalog: readonly SeasonPointer[],
  id: string,
  requested?: number,
): Promise<PlayerSeason[]> {
  const seasons: PlayerSeason[] = [];
  for (const { pointer, row } of await storedSeasons(ctx, catalog, "player", id))
    seasons.push({
      ...row,
      season: pointer.season,
      reader: lazySnapshot(ctx, pointer),
      games: async () => (await storedRow(ctx, "playerGames", id, pointer.season))?.games ?? [],
    });
  const budget = new ReadBudget();
  const live = await readMany(
    await unbuiltSeasons(ctx, catalog, "player", id, requested),
    async (ref) => {
      const reader = new Snapshot(ctx, ref, budget);
      return { reader, found: await livePlayer(reader, id) };
    },
  );
  for (const { reader, found } of live)
    if (found)
      seasons.push({
        ...found.row,
        season: reader.ref.season,
        reader: async () => reader,
        games: () => livePlayerGames(reader, id, found.gameIds),
      });
  return seasons.sort((a, b) => b.season - a.season);
}

type Game = Infer<typeof t.game>;
export async function liveTeam(reader: Snapshot, id: string) {
  const detail = await reader.team(id);
  if (!detail) return null;
  const row: TeamRow = { team: detail.team, metrics: flat(detail.metrics) };
  return { row, roster: detail.roster, gameIds: detail.gameIds };
}
/** Games a team's schedule lists and the snapshot holds, in schedule order. */
export async function liveTeamGames(reader: Snapshot, gameIds: readonly string[]): Promise<Game[]> {
  const games = await readMany(gameIds, (gameId) => reader.game(gameId));
  return games.flatMap((game) => (game ? [game.game] : []));
}
export type TeamSeason = TeamRow & {
  season: number;
  reader(): Promise<Snapshot>;
  games(): Promise<TeamGamesRow>;
};
/** A team's seasons, newest first. `only` restricts the search to one season
 * (a historical source team exists in one season alone). */
export async function teamSeasons(
  ctx: QueryCtx,
  catalog: readonly SeasonPointer[],
  id: string,
  requested?: number,
  only?: number,
): Promise<TeamSeason[]> {
  const scope = only === undefined ? catalog : catalog.filter((p) => p.season === only);
  const seasons: TeamSeason[] = [];
  for (const { pointer, row } of await storedSeasons(ctx, scope, "team", id))
    seasons.push({
      ...row,
      season: pointer.season,
      reader: lazySnapshot(ctx, pointer),
      games: async () =>
        (await storedRow(ctx, "teamGames", id, pointer.season)) ?? { roster: [], games: [] },
    });
  const budget = new ReadBudget();
  const live = await readMany(
    // A source team of one season is read from that season, never searched for.
    only === undefined
      ? await unbuiltSeasons(ctx, scope, "team", id, requested)
      : await readMany(
          scope.filter((pointer) => !built(pointer)),
          (pointer) => loadSeason(ctx, pointer),
        ),
    async (ref) => {
      const reader = new Snapshot(ctx, ref, budget);
      return { reader, found: await liveTeam(reader, id) };
    },
  );
  for (const { reader, found } of live)
    if (found)
      seasons.push({
        ...found.row,
        season: reader.ref.season,
        reader: async () => reader,
        games: async () => ({
          roster: found.roster,
          games: await liveTeamGames(reader, found.gameIds),
        }),
      });
  return seasons.sort((a, b) => b.season - a.season);
}

type Team = Infer<typeof t.team>;
/** A season's teams in id order: the stored list when built, else the snapshot. */
export async function seasonTeams(
  ctx: QueryCtx,
  pointer: SeasonPointer,
  reader: () => Promise<Snapshot>,
): Promise<Team[]> {
  const row = built(pointer) ? await storedRow(ctx, "league", "", pointer.season) : null;
  return row ? row.teams : (await (await reader()).teams()).map((team) => team.team);
}
/** A season's games in date order: the stored slate when built, else the snapshot. */
export async function seasonGames(
  ctx: QueryCtx,
  pointer: SeasonPointer,
  reader: () => Promise<Snapshot>,
): Promise<Game[]> {
  const row = built(pointer) ? await storedRow(ctx, "slate", "", pointer.season) : null;
  return row ? row.games : (await reader()).games();
}
