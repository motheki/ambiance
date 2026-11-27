/** Pure model of the cross-season typeahead index. No Convex access.
 *
 * Every searchable entity (an NFL or college player or team) has one entry that
 * holds a small contribution per season it appears in. Display fields, the
 * prominence score and the prefix keys are derived from those contributions, so
 * an entry is the same no matter in which order its seasons were synced. */
import { v, type Infer } from "convex/values";
import {
  normalizeSearchText,
  searchTokens,
  suggestionHref,
  type SearchKind,
  type SearchLeague,
  type Suggestion,
} from "../../src/lib/football/search";

export const league = v.union(v.literal("nfl"), v.literal("college"));
export const kind = v.union(v.literal("player"), v.literal("team"));
/** One season's view of an entity. */
export const contribution = v.object({
  season: v.number(),
  name: v.string(),
  /** Other names this entity is known by in this season (abbreviation, mascot). */
  aliases: v.array(v.string()),
  /** Players: display name of the team. */
  team: v.union(v.string(), v.null()),
  /** Players: position. Teams: conference (or NFL division). */
  group: v.union(v.string(), v.null()),
  /** Teams: "FBS"/"FCS" for college. */
  level: v.union(v.string(), v.null()),
  image: v.union(v.string(), v.null()),
  games: v.number(),
  /** Comparable production units (yards / touchdowns scaled), 0 when none. */
  production: v.number(),
});
export type Contribution = Infer<typeof contribution>;
export const shardEntity = v.object({ kind, id: v.string(), contribution });
export type ShardEntity = Infer<typeof shardEntity>;

/** Entities are partitioned so a season is synced in bounded transactions and a
 * shard's previous members can be diffed against its new ones. A 16,000-entity
 * college season is ~63 per shard. Changing this requires clearing the index
 * (searchEntries, searchKeys, searchMembers) and running the backfill again. */
export const SEARCH_SHARDS = 256;
/** Prefix keys are the first two characters of every name token. */
export const KEY_LENGTH = 2;
export const MAX_KEYS = 16;
const MAX_ALIASES = 24;

function fnv(text: string) {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return hash >>> 0;
}
export const entityShard = (kind: SearchKind, id: string) => fnv(`${kind}:${id}`) % SEARCH_SHARDS;
export const memberKey = (kind: SearchKind, id: string) => `${kind}:${id}`;
export function parseMemberKey(key: string): { kind: SearchKind; id: string } {
  const split = key.indexOf(":");
  const kind = key.slice(0, split);
  if (kind !== "player" && kind !== "team") throw new Error("INVALID_SEARCH_MEMBER");
  return { kind, id: key.slice(split + 1) };
}

const IMAGE_PATHS: Record<string, string[]> = {
  "static.www.nfl.com": ["/image/private/", "/image/upload/"],
  "a.espncdn.com": [
    "/i/teamlogos/nfl/",
    "/i/headshots/nfl/",
    "/i/teamlogos/ncaa/",
    "/i/headshots/college-football/",
  ],
};
/** Only images the site renders: the same paths as `src/components/data/image-url.ts`. */
export function allowedImage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" &&
      !url.username &&
      !url.port &&
      (IMAGE_PATHS[url.hostname] ?? []).some((path) => url.pathname.startsWith(path))
      ? url.href
      : null;
  } catch {
    return null;
  }
}

/** Roughly comparable across positions and leagues: 25 passing yards, 10
 * rushing or receiving yards, two tackles or half a sack each count as one. */
export function production(values: {
  passingYards?: number | null;
  rushingYards?: number | null;
  receivingYards?: number | null;
  tackles?: number | null;
  sacks?: number | null;
  interceptions?: number | null;
  points?: number | null;
}): number {
  const units =
    (values.passingYards ?? 0) / 25 +
    (values.rushingYards ?? 0) / 10 +
    (values.receivingYards ?? 0) / 10 +
    (values.tackles ?? 0) / 2 +
    (values.sacks ?? 0) * 2 +
    (values.interceptions ?? 0) * 3 +
    (values.points ?? 0) / 6;
  return Number.isFinite(units) && units > 0 ? Math.round(units * 10) / 10 : 0;
}

export const span = (first: number, last: number) =>
  first === last ? `${first}` : `${first}–${last}`;

export type DerivedEntry = {
  name: string;
  /** Normalized names, most recent first. The first is the canonical name. */
  aliases: string[];
  /** Search-index text: the normalized aliases joined. */
  text: string;
  detail: string;
  image: string | null;
  first: number;
  last: number;
  score: number;
  keys: string[];
};

/** Teams rank above players with the same match quality; within players the
 * career's production, then its length, then how recent it is. */
export function score(kind: SearchKind, seasons: Contribution[]): number {
  const last = seasons.at(-1)!;
  if (kind === "team") return 100_000 + (last.level === "FCS" ? 0 : 2_000) + last.season;
  const total = seasons.reduce((sum, s) => sum + s.production, 0);
  const games = seasons.reduce((sum, s) => sum + s.games, 0);
  return Math.round(Math.log10(1 + total) * 1000 + Math.min(games, 400) + (last.season - 1900) * 5);
}

export function deriveEntry(
  league: SearchLeague,
  kind: SearchKind,
  seasons: Contribution[],
): DerivedEntry {
  if (!seasons.length) throw new Error("EMPTY_SEARCH_ENTRY");
  const ordered = [...seasons].sort((a, b) => a.season - b.season);
  const latest = ordered.at(-1)!;
  const first = ordered[0].season;
  const last = latest.season;
  const aliases: string[] = [];
  for (const s of [...ordered].reverse())
    for (const alias of [s.name, ...s.aliases]) {
      const normalized = normalizeSearchText(alias);
      if (normalized && !aliases.includes(normalized) && aliases.length < MAX_ALIASES)
        aliases.push(normalized);
    }
  const keys: string[] = [];
  for (const alias of aliases)
    for (const token of searchTokens(alias)) {
      const key = token.slice(0, KEY_LENGTH);
      if (!keys.includes(key) && keys.length < MAX_KEYS) keys.push(key);
    }
  const image = [...ordered].reverse().find((s) => s.image)?.image ?? null;
  const parts =
    kind === "player"
      ? [latest.group, latest.team, span(first, last)]
      : league === "college"
        ? [latest.group, latest.level]
        : [latest.group, span(first, last)];
  return {
    name: latest.name,
    aliases,
    text: aliases.join(" "),
    detail: parts.filter(Boolean).join(" · "),
    image,
    first,
    last,
    score: score(kind, ordered),
    keys,
  };
}

/** Insert or replace one season's contribution; returns null when unchanged. */
export function withContribution(
  seasons: Contribution[],
  next: Contribution,
): Contribution[] | null {
  const index = seasons.findIndex((s) => s.season === next.season);
  if (index >= 0 && sameContribution(seasons[index], next)) return null;
  const result = seasons.filter((s) => s.season !== next.season);
  result.push(next);
  return result.sort((a, b) => a.season - b.season);
}
function sameContribution(a: Contribution, b: Contribution) {
  return (
    a.season === b.season &&
    a.name === b.name &&
    a.team === b.team &&
    a.group === b.group &&
    a.level === b.level &&
    a.image === b.image &&
    a.games === b.games &&
    a.production === b.production &&
    a.aliases.length === b.aliases.length &&
    a.aliases.every((alias, i) => alias === b.aliases[i])
  );
}

/** 0 exact, 1 prefix, 2 every query word starts a name word; null no match. */
export function matchClass(query: string, aliases: readonly string[]): 0 | 1 | 2 | null {
  const words = searchTokens(query);
  if (!words.length) return null;
  let best: 1 | 2 | null = null;
  for (const alias of aliases) {
    if (alias === query) return 0;
    if (alias.startsWith(query)) best = 1;
    else if (best === null) {
      const tokens = searchTokens(alias);
      if (words.every((word) => tokens.some((token) => token.startsWith(word)))) best = 2;
    }
  }
  return best;
}

export type Candidate = {
  league: SearchLeague;
  kind: SearchKind;
  entityId: string;
  name: string;
  aliases: string[];
  detail: string;
  image: string | null;
  score: number;
};
/** Exact, then prefix, then word-prefix; within a class the more prominent and
 * recent entity first. Duplicates (an entity found twice) collapse. */
export function rankCandidates(
  query: string,
  candidates: Candidate[],
  limit: number,
): Suggestion[] {
  const seen = new Set<string>();
  const ranked: { candidate: Candidate; match: number }[] = [];
  for (const candidate of candidates) {
    const id = `${candidate.league}:${candidate.kind}:${candidate.entityId}`;
    if (seen.has(id)) continue;
    const match = matchClass(query, candidate.aliases);
    if (match === null) continue;
    seen.add(id);
    ranked.push({ candidate, match });
  }
  ranked.sort(
    (a, b) =>
      a.match - b.match ||
      b.candidate.score - a.candidate.score ||
      a.candidate.name.localeCompare(b.candidate.name) ||
      a.candidate.league.localeCompare(b.candidate.league) ||
      a.candidate.entityId.localeCompare(b.candidate.entityId),
  );
  return ranked.slice(0, limit).map(({ candidate: c }) => ({
    league: c.league,
    kind: c.kind,
    id: c.entityId,
    name: c.name,
    detail: c.detail,
    image: c.image,
    href: suggestionHref(c.league, c.kind, c.entityId),
  }));
}
