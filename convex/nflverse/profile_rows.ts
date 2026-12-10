/** Profile rows: what a player or team page shows of one season, kept as one
 * small document per entity per season (table `footballProfiles`).
 *
 * A snapshot is content-addressed: finding one player in one season opens the
 * manifest, an index page and a shared detail page, and a profile repeats that
 * for every season of a career and every game of the selected season. These
 * rows hold the same facts keyed by the entity, so a profile is one index range
 * instead of hundreds of content documents.
 *
 * The rows are derived and rebuildable. `nflverse/profiles` writes them after
 * each publication and then marks the season in the catalog; readers use a
 * season's rows only while that mark names this format, and read the snapshot
 * otherwise, so an answer never depends on whether the build has run.
 *
 * This module is format only (the schema imports it): no database access. */
import { v, type Infer } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import * as c from "../compact";
import type * as t from "../validators";
import { packText, unpackJson } from "../pack";

/** Bump when the stored shape of any row changes: every season is then read
 * from its snapshot until its rows are rebuilt. */
export const PROFILE_VERSION = 1;

export const profileKind = v.union(
  // A player's season: biography, season metrics and regular-season totals.
  v.literal("player"),
  // The player's games of that season with their line in each.
  v.literal("playerGames"),
  // A team's season: identity and season metrics.
  v.literal("team"),
  // The team's roster pages and games of that season.
  v.literal("teamGames"),
  // Every team of a season (entity "").
  v.literal("league"),
  // Every game of a season (entity "").
  v.literal("slate"),
  // Build bookkeeping of a season (entity ""): row digests and build state.
  v.literal("digest"),
  v.literal("state"),
);
export type ProfileKind = Infer<typeof profileKind>;

type Fact = Infer<typeof c.fact>;
type Game = Infer<typeof t.game>;
type Team = Infer<typeof t.team>;
/** Facts as consecutive (category, key, value) triples: a third of the JSON of
 * one object per fact, in a document and in memory. */
export type Flat = (number | null)[];
export const flatFacts = v.array(v.union(v.number(), v.null()));
export function flat(facts: readonly Fact[]): Flat {
  const out: Flat = new Array(facts.length * 3);
  for (let i = 0; i < facts.length; i++) {
    out[i * 3] = facts[i].c;
    out[i * 3 + 1] = facts[i].k;
    out[i * 3 + 2] = facts[i].v;
  }
  return out;
}
export function facts(values: Flat): Fact[] {
  if (values.length % 3 !== 0) throw new Error("INVALID_PROFILE_FACTS");
  const out: Fact[] = [];
  for (let i = 0; i < values.length; i += 3) {
    const category = values[i];
    const key = values[i + 1];
    if (typeof category !== "number" || typeof key !== "number")
      throw new Error("INVALID_PROFILE_FACTS");
    out.push({ c: category, k: key, v: values[i + 2] });
  }
  return out;
}

export type PlayerRow = {
  player: Infer<typeof c.compactPlayer>;
  metrics: Flat;
  /** Regular-season totals over every team, for career sums; null without one. */
  career: Flat | null;
};
/** In the order of the player's games; `stats` holds each line the game's box
 * score has for the player (none when it lists no line). */
export type PlayerGamesRow = { games: { game: Game; stats: Flat[] }[] };
export type TeamRow = { team: Team; metrics: Flat };
/** `roster` lists content hashes of the season's roster pages. */
export type TeamGamesRow = { roster: string[]; games: Game[] };
export type LeagueRow = { teams: Team[] };
export type SlateRow = { games: Game[] };
/** `rows` maps `rowKey` to the digest of the row last written. */
export type DigestRow = { rows: Record<string, string> };
/** `dirty` while a build is writing rows: the digests then no longer describe
 * what is stored, and the next build writes every row. `pending` names the
 * rows that build adds, which the digests do not list yet: were it interrupted
 * and the season republished without them, nothing else would know to remove
 * them. */
export type StateRow = {
  version: number;
  generation: string;
  dirty: boolean;
  pending?: string[];
};

export type RowOf = {
  player: PlayerRow;
  playerGames: PlayerGamesRow;
  team: TeamRow;
  teamGames: TeamGamesRow;
  league: LeagueRow;
  slate: SlateRow;
  digest: DigestRow;
  state: StateRow;
};

const CODES: Record<ProfileKind, string> = {
  player: "p",
  playerGames: "g",
  team: "t",
  teamGames: "s",
  league: "l",
  slate: "d",
  digest: "x",
  state: "y",
};
/** A row's key in a season's digests. */
export const rowKey = (kind: ProfileKind, entityId: string) => `${CODES[kind]}${entityId}`;
const KINDS = new Map(Object.entries(CODES).map(([kind, code]) => [code, kind as ProfileKind]));
/** The row a digest key names. */
export function keyRow(key: string): { kind: ProfileKind; entityId: string } {
  const kind = KINDS.get(key[0]);
  if (!kind) throw new Error("INVALID_PROFILE_KEY");
  return { kind, entityId: key.slice(1) };
}

export const unpackRow = <K extends ProfileKind>(doc: Doc<"footballProfiles">) =>
  unpackJson<RowOf[K]>(doc.packed);

/** A row as it is stored, and the digest that tells a later build whether it
 * changed. 53 bits: a collision leaves one row one publication behind. */
export function encodeRow<K extends ProfileKind>(kind: K, entityId: string, value: RowOf[K]) {
  const json = JSON.stringify(value);
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < json.length; i++) {
    const code = json.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  const digest = (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  return { kind, entityId, digest, pack: () => packText(json), bytes: json.length };
}
