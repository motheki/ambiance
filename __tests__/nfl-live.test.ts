/** Opt-in verification against ONLY public my_db.nfl; never private schemas.
 * NFL_LIVE_TEST=1 node --env-file=.env.local node_modules/vitest/vitest.mjs run tests/nfl-live.test.ts
 * Reads publication + native aggregates. The lock test updates a row inside
 * transactions which are ALWAYS rolled back; no import or publication here.
 */
import { expect, it } from "vitest";
import { Client } from "pg";
import { connectionConfig } from "../src/lib/motherduck";
import { createNflStore, NFL_SQL } from "../src/lib/nfl-store";
const live = process.env.NFL_LIVE_TEST === "1" ? it : it.skip;

live(
  "both real seasons match native raw/staging aggregates and the bounded public contract",
  async () => {
    const config = connectionConfig();
    expect(config.database).toBe("my_db");
    const client = new Client(config);
    await client.connect();
    try {
      const store = createNflStore();
      for (const season of [2025, 2026]) {
        const dataset = await store.getDataset(season);
        expect(dataset).not.toBeNull();
        expect(dataset!.seasons).toEqual([2026, 2025]);
        expect(dataset!.players.length).toBeLessThanOrEqual(4000);
        expect(dataset!.teams).toHaveLength(32);
        const head = (
          await client.query(
            "SELECT s.run_id,s.snapshot_id FROM my_db.nfl.analytics_head h JOIN my_db.nfl.analytics_snapshots s USING(snapshot_id) WHERE h.season=$1",
            [season],
          )
        ).rows[0];
        const stats = (
          await client.query(
            `SELECT count(*) AS rows,
        count(*) FILTER (WHERE json_extract_string(payload,'$.player_id') IS NOT NULL) AS identified,
        sum(CAST(json_extract_string(payload,'$.passing_yards') AS BIGINT)) AS passing_yards,
        sum(CAST(json_extract_string(payload,'$.rushing_yards') AS BIGINT)) AS rushing_yards,
        sum(CAST(json_extract_string(payload,'$.receiving_yards') AS BIGINT)) AS receiving_yards
        FROM my_db.nfl.raw_rows WHERE run_id=$1 AND season=$2 AND source_name='player_stats'`,
            [head.run_id, season],
          )
        ).rows[0];
        for (const [key, rawKey] of [
          ["passingYards", "passing_yards"],
          ["rushingYards", "rushing_yards"],
          ["receivingYards", "receiving_yards"],
        ] as const) {
          expect(
            dataset!.players.reduce((sum, p) => sum + (p[key] ?? 0), 0),
          ).toBe(Number(stats[rawKey]));
        }
        expect(dataset!.players.filter((p) => p.games !== null)).toHaveLength(
          Number(stats.identified),
        );
        for (const kind of ["players", "teams", "games"] as const) {
          const count = (
            await client.query(
              `SELECT count(*) AS n, count(DISTINCT id) AS unique_ids FROM my_db.nfl.staging_${kind} WHERE snapshot_id=$1`,
              [head.snapshot_id],
            )
          ).rows[0];
          expect(Number(count.n)).toBe(dataset![kind].length);
          expect(Number(count.unique_ids)).toBe(Number(count.n));
        }
        expect(
          dataset!.sources.find((s) => s.name === "NFLverse player_stats")!
            .rows,
        ).toBe(Number(stats.rows));
        const ratingDenominators = Object.fromEntries(
          ["QB", "RB", "WR", "TE"].map((position) => [
            position,
            dataset!.players.filter(
              (p) => p.position === position && p.rating !== null,
            ).length,
          ]),
        );
        console.log(
          JSON.stringify({
            season,
            updatedAt: dataset!.updatedAt,
            snapshotId: head.snapshot_id,
            players: dataset!.players.length,
            teams: dataset!.teams.length,
            games: dataset!.games.length,
            completedGames: dataset!.games.filter(
              (g) => g.homeScore !== null && g.awayScore !== null,
            ).length,
            bytes: Buffer.byteLength(JSON.stringify(dataset)),
            stats,
            ratingDenominators,
            sources: dataset!.sources.map((s) => ({
              name: s.name,
              rows: s.rows,
              retrievedAt: s.retrievedAt,
            })),
          }),
        );
      }
    } finally {
      await client.end();
    }
  },
  60_000,
);

live(
  "MotherDuck MVCC rejects simultaneous publishers and the watermark rejects stale runs",
  async () => {
    const config = connectionConfig();
    expect(config.database).toBe("my_db");
    const a = new Client(config),
      b = new Client(config);
    await a.connect();
    await b.connect();
    try {
      await a.query("BEGIN TRANSACTION");
      expect(
        (await a.query(NFL_SQL.guard, [new Date().toISOString()])).rows,
      ).toHaveLength(1);
      await b.query("BEGIN TRANSACTION");
      await expect(
        b.query(NFL_SQL.guard, [new Date().toISOString()]),
      ).rejects.toThrow();
      await b.query("ROLLBACK");
      await a.query("ROLLBACK");
      await b.query("BEGIN TRANSACTION");
      expect(
        (await b.query(NFL_SQL.guard, ["1970-01-01T00:00:00.000Z"])).rows,
      ).toHaveLength(0);
    } finally {
      await a.query("ROLLBACK").catch(() => {});
      await b.query("ROLLBACK").catch(() => {});
      await a.end();
      await b.end();
    }
  },
  30_000,
);
