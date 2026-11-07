/** Read-only parity audit against the source snapshot; never writes either database. */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../../convex/_generated/api";
import { createNflStore } from "../../src/lib/nfl-store";
import { createNflQuestionStore } from "../../src/lib/nfl-question";
const [snapshot, directory, deployment] = process.argv.slice(2);
if (!snapshot || !directory || !/^[a-z]+-[a-z]+-\d+$/.test(deployment ?? ""))
  throw new Error(
    "Usage: verify.ts <my_db.duckdb> <export-directory> <deployment>",
  );
const manifest = JSON.parse(
  await readFile(resolve(directory, "manifest.json"), "utf8"),
);
const instance = await DuckDBInstance.create(snapshot, {
  access_mode: "READ_ONLY",
  threads: "2",
});
const db = await instance.connect();
const clientFactory = () => ({
  connect: async () => {},
  end: async () => {},
  query: async (sql: string, values?: unknown[]) => ({
    rows: (
      await db.runAndReadAll(sql, values as DuckDBValue[] | undefined)
    ).getRowObjectsJson(),
  }),
});
const environment = {
  AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
  AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
  AMBIANCE_MOTHERDUCK_TOKEN: "local-snapshot-only",
};
const store = createNflStore({ environment, clientFactory });
const answer = createNflQuestionStore({ environment, clientFactory });
const client = new ConvexHttpClient(`https://${deployment}.convex.cloud`);
let checks = 0;
function same(label: string, actual: unknown, expected: unknown) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(
      `Parity mismatch: ${label}\n${JSON.stringify({ actual, expected }).slice(0, 6000)}`,
    );
  }
  checks++;
}
try {
  const years = await store.getAvailableSeasons();
  same("seasons", await client.query(api.football.seasons, {}), years);
  let players = 0,
    games = 0;
  for (const year of years) {
    const expected = await store.getDataset(year);
    const actual = await client.query(api.football.dataset, { season: year });
    same(`dataset/${year}`, actual, expected);
    players += actual!.players.length;
    games += actual!.games.length;
    if ([2026, 2025, 2024, 2000, 1920].includes(year)) {
      for (const p of actual!.players
        .filter((p) => ["QB", "RB", "WR", "K", "LB"].includes(p.position))
        .slice(0, 5)) {
        const a = await client.query(api.football.playerProfile, {
          id: p.id,
          season: year,
        });
        const e = await store.getPlayerProfile(p.id, year);
        // Provenance may be the season-wide receipt instead of the last game receipt.
        same(
          `player/${p.id}/${year}`,
          { ...a, sources: [] },
          { ...e, sources: [] },
        );
      }
      const team = actual!.teams[0];
      if (team)
        same(
          `team/${team.id}/${year}`,
          await client.query(api.football.teamProfile, {
            id: team.id,
            season: year,
          }),
          await store.getTeamProfile(team.id, year),
        );
      const game = actual!.games.find((g) => g.completed);
      if (game)
        same(
          `game/${game.id}`,
          await client.query(api.football.gameProfile, { id: game.id }),
          await store.getGameProfile(game.id),
        );
    }
    if (year % 10 === 0) console.log(`Verified through ${year}`);
  }
  same("player total", players, manifest.sourceCounts.players);
  same("game total", games, manifest.sourceCounts.games);
  for (const question of [
    "most passing yards in 2024",
    "most passing yards per game in 2024",
    "most rushing yards in 2024",
    "most receiving yards in 2024",
    "highest completion percentage in 2024",
    "most interceptions thrown in 2024",
    "Patrick Mahomes passing yards in 2024",
    "Tom Brady career passing yards",
    "Tom Brady vs Patrick Mahomes career passing yards",
    "Chiefs passing yards in 2024",
    "most passing yards in 2024 playoffs",
    "most sacks in 2024",
  ]) {
    const expected = await answer(question);
    const actual = await client.query(api.questions.ask, { question });
    // IEEE floating aggregation can differ in the last decimal; preserve display precision.
    const normalize = (r: typeof actual) => ({
      kind: r.kind,
      season: r.season,
      metric: r.metric,
      rows: r.rows.map((row) => ({
        ...row,
        value: Math.round(row.value * 1e8) / 1e8,
      })),
      matches: r.matches,
    });
    same(`question: ${question}`, normalize(actual), normalize(expected));
  }
  const report = {
    status: "passed",
    publication: manifest.publication,
    deployment,
    checkedAt: new Date().toISOString(),
    checks,
    seasons: years.length,
    players,
    games,
  };
  await writeFile(
    resolve(directory, "verification.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report));
} finally {
  db.closeSync();
  instance.closeSync();
}
