import { v, type Infer } from "convex/values";
import * as t from "./validators";

export const seasonMetadata = v.object({
  season: v.number(),
  sources: v.array(t.source),
  coverage: v.array(t.coverage),
  updatedAt: v.string(),
  // Optional for generations written before private sentinel retention existed.
  unattributedPlayerStats: v.optional(v.number()),
  unattributedTeamStats: v.optional(v.number()),
});
export const playerRow = v.object({
  playerId: v.string(),
  searchName: v.string(),
  player: t.player,
});
export const detailRow = v.object({
  playerId: v.string(),
  metrics: v.array(t.metric),
});
export const teamRow = v.object({
  teamId: v.string(),
  team: t.team,
  metrics: v.array(t.metric),
});
export const rosterRow = v.object({
  teamId: v.string(),
  playerId: v.string(),
  player: t.player,
});
export const gameRow = v.object({ gameId: v.string(), game: t.game });
export const appearanceRow = v.object({
  playerId: v.string(),
  gameId: v.string(),
  player: t.player,
  metrics: v.array(t.metric),
});
export const unattributedRow = v.object({
  gameId: v.string(),
  teamId: v.union(v.string(), v.null()),
  // Optional only for legacy sentinel observations; new projections emit all fields.
  playerId: v.optional(v.union(v.string(), v.null())),
  sourceRowOrdinal: v.number(),
  sourcePlayerId: v.union(v.string(), v.null()),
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
  metrics: v.array(t.metric),
});
export const gameTeamRow = v.object({
  gameId: v.string(),
  teamId: v.string(),
  metrics: v.array(t.metric),
});
export const playRow = v.object({
  gameId: v.string(),
  ordinal: v.number(),
  play: t.gameProfile.fields.plays.element,
});
export const statistic = v.object({
  playerId: v.string(),
  name: v.string(),
  position: v.string(),
  team: v.union(v.string(), v.null()),
  season: v.number(),
  value: v.number(),
  perGame: v.union(v.number(), v.null()),
  qualified: v.boolean(),
});
export const statisticRow = statistic.extend({
  metric: v.string(),
  seasonType: v.number(),
  scopeTeam: v.string(),
});
export const aggregateRow = v.object({
  playerId: v.string(),
  seasonType: v.number(),
  scopeTeam: v.string(),
  games: v.number(),
  metrics: v.array(t.metric),
  completeKeys: v.array(v.string()),
});
export const aliasRow = v.object({
  kind: v.union(v.literal("player"), v.literal("game")),
  alias: v.string(),
  target: v.string(),
});
export const rows = v.union(
  v.object({ kind: v.literal("players"), data: playerRow }),
  v.object({ kind: v.literal("details"), data: detailRow }),
  v.object({ kind: v.literal("teams"), data: teamRow }),
  v.object({ kind: v.literal("rosters"), data: rosterRow }),
  v.object({ kind: v.literal("games"), data: gameRow }),
  v.object({ kind: v.literal("appearances"), data: appearanceRow }),
  v.object({ kind: v.literal("unattributed"), data: unattributedRow }),
  v.object({ kind: v.literal("gameTeams"), data: gameTeamRow }),
  v.object({ kind: v.literal("plays"), data: playRow }),
  v.object({ kind: v.literal("statistics"), data: statisticRow }),
  v.object({ kind: v.literal("aggregates"), data: aggregateRow }),
  v.object({ kind: v.literal("aliases"), data: aliasRow }),
);
export type NativeRow = Infer<typeof rows>;
export const countFields = {
  players: v.number(),
  details: v.number(),
  teams: v.number(),
  rosters: v.number(),
  games: v.number(),
  appearances: v.number(),
  unattributed: v.optional(v.number()),
  gameTeams: v.number(),
  plays: v.number(),
  statistics: v.number(),
  aggregates: v.number(),
  aliases: v.number(),
};
export const counts = v.object(countFields);
// New runs always write every count; old stored generations may omit new kinds.
export type Counts = Required<Infer<typeof counts>>;
export const emptyCounts = (): Counts => ({
  players: 0,
  details: 0,
  teams: 0,
  rosters: 0,
  games: 0,
  appearances: 0,
  unattributed: 0,
  gameTeams: 0,
  plays: 0,
  statistics: 0,
  aggregates: 0,
  aliases: 0,
});
export const MAX_SEASONS = 160;
// A dataset returns one player array. Bound it at Convex's 8,192-value limit,
// not a modern-roster estimate: historical seasons retain roster-local records.
export const MAX_PLAYERS = 8192;
// The live 2025 projection exceeds 236k rows. Allow growth without widening
// the runner's independent 128 MiB payload ceiling or per-mutation limits.
export const MAX_ROWS = 300_000;
// Keep calls bounded without requiring thousands of round trips for a modern season.
// The independent byte cap still splits larger metric documents into smaller batches.
export const BATCH_ROWS = 400;
export const BATCH_BYTES = 500_000;
export const DOCUMENT_BYTES = 60_000;
export function bytes(value: unknown): number {
  // Count JSON UTF-8 without allocating a second buffer for every planning/read
  // budget check. JSON.stringify escapes lone surrogates (well-formed JSON).
  const json = JSON.stringify(value);
  let length = json.length;
  for (let i = 0; i < json.length; i++) {
    const code = json.charCodeAt(i);
    if (code < 0x80) continue;
    if (code < 0x800) length++;
    else if (code >= 0xd800 && code <= 0xdbff) {
      length += 2;
      i++;
    } else length += 2;
  }
  return length;
}
export function rowKey(row: NativeRow): string {
  switch (row.kind) {
    case "players":
    case "details":
      return row.data.playerId;
    case "teams":
      return row.data.teamId;
    case "games":
      return row.data.gameId;
    case "rosters":
      return JSON.stringify([row.data.teamId, row.data.playerId]);
    case "appearances":
      return JSON.stringify([row.data.gameId, row.data.playerId]);
    case "unattributed":
      // Legacy/player ordinals keep their keys; team-source ordinals are separate.
      return row.data.sourceDataset === "teamStats"
        ? `teamStats/${row.data.sourceRowOrdinal}`
        : String(row.data.sourceRowOrdinal);
    case "gameTeams":
      return JSON.stringify([row.data.gameId, row.data.teamId]);
    case "plays":
      return JSON.stringify([row.data.gameId, row.data.play.id]);
    case "statistics":
      return JSON.stringify([
        row.data.metric,
        row.data.seasonType,
        row.data.scopeTeam,
        row.data.playerId,
      ]);
    case "aggregates":
      return JSON.stringify([
        row.data.playerId,
        row.data.seasonType,
        row.data.scopeTeam,
      ]);
    case "aliases":
      return JSON.stringify([row.data.kind, row.data.alias]);
  }
}
export async function digest(value: unknown): Promise<string> {
  const result = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return Array.from(new Uint8Array(result), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
export const tableFor = {
  players: "footballPlayers",
  details: "footballPlayerDetails",
  teams: "footballTeams",
  rosters: "footballRosters",
  games: "footballGames",
  appearances: "footballAppearances",
  unattributed: "footballUnattributedPlayerStats",
  gameTeams: "footballGameTeams",
  plays: "footballPlays",
  statistics: "footballStatistics",
  aggregates: "footballAggregates",
  aliases: "footballNativeAliases",
} as const;
