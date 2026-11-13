import type { SeasonProjection } from "./model";
import type { NativeRow } from "../native";

/** Typed domain documents only; no generic serialized read models. */
export function* documents(p: SeasonProjection): Generator<NativeRow> {
  const names = new Map(p.names.map((n) => [n.playerId, n.searchName]));
  for (const player of p.players)
    yield {
      kind: "players",
      data: { playerId: player.id, searchName: names.get(player.id)!, player },
    };
  for (const { playerId, detail } of p.details)
    yield { kind: "details", data: { playerId, metrics: detail.metrics } };
  for (const profile of p.teams) {
    yield {
      kind: "teams",
      data: {
        teamId: profile.team.id,
        team: profile.team,
        metrics: profile.metrics,
      },
    };
    for (const player of profile.players)
      yield {
        kind: "rosters",
        data: { teamId: profile.team.id, playerId: player.id, player },
      };
  }
  for (const profile of p.games) {
    yield {
      kind: "games",
      data: { gameId: profile.game.id, game: profile.game },
    };
    for (const { player, metrics } of profile.playerStats)
      yield {
        kind: "appearances",
        data: { gameId: profile.game.id, playerId: player.id, player, metrics },
      };
    for (const stats of profile.teamStats)
      yield { kind: "gameTeams", data: { gameId: profile.game.id, ...stats } };
    for (const [ordinal, play] of profile.plays.entries())
      yield { kind: "plays", data: { gameId: profile.game.id, ordinal, play } };
  }
  for (const data of p.unattributed) yield { kind: "unattributed", data };
  for (const [key, rows] of Object.entries(p.statistics)) {
    const [, metric, type, , team] = key.split("/");
    for (const row of rows)
      yield {
        kind: "statistics",
        // A fixed object shape matters here: modern seasons emit >130k of these
        // twice (preflight and writes). Spread-and-extend creates heavy transient
        // property storage in V8 even though only one batch is retained.
        data: {
          playerId: row.playerId,
          name: row.name,
          position: row.position,
          season: row.season,
          team: row.team,
          value: row.value,
          perGame: row.perGame,
          qualified: row.qualified,
          metric,
          seasonType: +type,
          scopeTeam: team === "all" ? "" : team,
        },
      };
  }
  for (const data of p.aggregates) yield { kind: "aggregates", data };
  for (const data of p.aliases) yield { kind: "aliases", data };
}
