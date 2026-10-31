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
  const data = await store.getDataset(season);
  assert.ok(
    data && data.games.length && data.teams.length,
    `Empty season ${season}`,
  );
  assert.ok(data.sources.some((source) => /nflverse/i.test(source.name)));
  const game = await store.getGameProfile(data.games[0].id);
  assert.equal(game?.game.id, data.games[0].id);
  const team = await store.getTeamProfile(data.teams[0].id, season);
  assert.ok(team?.games.length);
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
      ],
    },
    null,
    2,
  ),
);
