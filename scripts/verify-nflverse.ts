/** Read-only end-to-end check of the published warehouse and public query layer. */
import assert from "node:assert/strict";
import { createConnection } from "../src/lib/motherduck";
import { createNflStore } from "../src/lib/nfl-store";
import { createNflQuestionStore } from "../src/lib/nfl-question";

const store = createNflStore();
const years = await store.getAvailableSeasons();
assert.ok(years.length > 0, "No published seasons");
const inventory = await createConnection()(async (client) => {
  const result = await client.query(`SELECT
    (SELECT count(*) FROM my_db.nflverse_meta.assets) AS assets,
    (SELECT sum(rows) FROM my_db.nflverse_meta.assets) AS raw_rows,
    (SELECT count(*) FROM my_db.football_staging.games) AS games,
    (SELECT count(*) FROM my_db.football_analytics.players) AS player_seasons`);
  return result.rows[0];
});
for (const season of new Set([years[0], years.at(-1)!])) {
  const data = await store.getDirectory(season);
  assert.ok(data && data.teams.length, `Empty season ${season}`);
  assert.ok(!("players" in data), "Directory leaked the player population");
  assert.ok(data.sources.some((source) => /nflverse/i.test(source.name)));
  if (data.games.length) {
    const game = await store.getGameProfile(data.games[0].id);
    assert.equal(game?.game.id, data.games[0].id);
  }
  const team = await store.getTeamProfile(data.teams[0].id, season);
  assert.equal(team?.team.id, data.teams[0].id);
  const historical = await store.searchPlayers({ query: "", season, limit: 1 });
  assert.ok(historical.players.length, `No players for ${season}`);
  const player = await store.getPlayerProfile(historical.players[0].id, season);
  assert.equal(player?.player.season, season);
  if (!data.games.length) {
    assert.equal(player?.games.length, 0, "Invented historical games");
    assert.equal(player?.player.games, null, "Unknown games became zero");
  }
}
const answer = await createNflQuestionStore()("passing yards leaders");
assert.ok(answer.rows.length > 0, "No observed passing leaders");
const leader = answer.rows[0];
const profile = await store.getPlayerProfile(leader.playerId, answer.season);
assert.equal(
  profile?.player.passingYards,
  leader.value,
  "Question and profile disagree",
);
const search = await store.searchPlayers({
  query: leader.name,
  season: answer.season,
});
assert.ok(search.players.some((player) => player.id === leader.playerId));
const named = await createNflQuestionStore()(
  `${leader.name} passing yards`,
  answer.season,
);
assert.equal(named.rows[0]?.value, leader.value);
const samples = await createConnection()(async (client) => {
  const aliases =
    await client.query(`SELECT a.alias_id,a.player_id,max(p.season) AS season
    FROM my_db.football_analytics.player_aliases a
    JOIN my_db.football_analytics.players p ON p.id=a.player_id
    WHERE regexp_full_match(a.alias_id,'[0-9]{1,12}')
    GROUP BY a.alias_id,a.player_id ORDER BY season DESC,a.alias_id LIMIT 1`);
  const enrichment = await client.query(`SELECT player_id,season
    FROM my_db.football_analytics.player_enrichment
    WHERE json_array_length(metrics)>0 ORDER BY season DESC,player_id LIMIT 1`);
  const playoff = await client.query(`SELECT p.game_id,p.player_id,p.season
    FROM my_db.football_staging.game_players p
    JOIN my_db.nflverse_meta.game_player_inputs i USING(game_id,player_id,team_id)
    WHERE p.season_type=3 AND i.source_kind='snap_counts'
    ORDER BY p.season DESC,p.game_id,p.player_id LIMIT 1`);
  const traded = await client.query(`SELECT player_id,season
    FROM my_db.football_analytics.team_players
    WHERE try_cast(payload->>'receivingYards' AS DOUBLE)>0
    GROUP BY player_id,season HAVING count(DISTINCT team_id)>1
    ORDER BY season DESC,player_id LIMIT 1`);
  const memberships = traded.rows[0]
    ? await client.query(
        `SELECT team_id,payload->>'receivingYards' AS yards
      FROM my_db.football_analytics.team_players
      WHERE player_id=$1 AND season=$2 AND try_cast(payload->>'receivingYards' AS DOUBLE)>0
      ORDER BY team_id LIMIT 4`,
        [traded.rows[0].player_id, traded.rows[0].season],
      )
    : { rows: [] };
  return {
    alias: aliases.rows[0],
    enrichment: enrichment.rows[0],
    playoff: playoff.rows[0],
    traded: traded.rows[0],
    memberships: memberships.rows,
  };
});
assert.ok(samples.alias, "No legacy player aliases");
const aliased = await store.getPlayerProfile(
  String(samples.alias.alias_id),
  Number(samples.alias.season),
);
assert.equal(
  aliased?.player.id,
  samples.alias.player_id,
  "Legacy link resolves incorrectly",
);
assert.ok(samples.enrichment, "No supplementary player observations");
const enriched = await store.getPlayerProfile(
  String(samples.enrichment.player_id),
  Number(samples.enrichment.season),
);
assert.ok(enriched?.metrics.length, "Enrichment absent from profile");
assert.ok(enriched?.sources.length, "Enrichment has no provenance");
const oldest = await store.searchPlayers({
  query: "",
  season: years.at(-1),
  limit: 1,
});
const fallback = await store.getPlayerProfile(oldest.players[0].id, years[0]);
assert.ok(
  fallback,
  "Existing historical player returned 404 for another season",
);
assert.equal(fallback.seasonFallback?.requested, years[0]);
assert.equal(fallback.seasonFallback?.selected, fallback.player.season);
assert.ok(samples.playoff, "No playoff snap-count appearances");
const playoff = await store.getPlayerProfile(
  String(samples.playoff.player_id),
  Number(samples.playoff.season),
);
const appearance = playoff?.gameStats.find(
  (game) => game.gameId === samples.playoff.game_id,
);
assert.ok(appearance, "Playoff snap participant is missing from the profile");
assert.ok(
  appearance.metrics.some((metric) => metric.category === "snaps"),
  "Playoff snaps missing",
);
assert.ok(
  samples.traded && samples.memberships.length > 1,
  "No multi-team receiving sample",
);
for (const membership of samples.memberships) {
  const team = await store.getTeamProfile(
    String(membership.team_id),
    Number(samples.traded.season),
  );
  assert.equal(team?.rosterStatsScope, "team");
  assert.equal(
    team?.players.find((player) => player.id === samples.traded.player_id)
      ?.receivingYards,
    Number(membership.yards),
    "Team roster shows another team's receiving production",
  );
}
console.log(
  JSON.stringify(
    {
      status: "passed",
      inventory,
      seasons: { first: years.at(-1), last: years[0], count: years.length },
      checked: [
        "dataset",
        "search",
        "game",
        "team",
        "player",
        "leaderboard",
        "named question",
        "historical roster-only profiles",
        "legacy aliases",
        "supplementary metrics",
        "explicit season fallback",
        "playoff snap-count appearances",
        "traded-player team totals",
      ],
    },
    null,
    2,
  ),
);
