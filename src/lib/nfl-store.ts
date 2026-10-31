/** Node-only warehouse implementation (CLI + server-only facade).
 * The ONLY database namespace touched is my_db.nfl. No application-private
 * archive/draft queries. Raw/staging/analytics are native MotherDuck tables,
 * not remote views; serving never downloads NFLverse assets.
 *
 * One transaction updates a singleton row BEFORE reading remote assets. DuckDB
 * MVCC rejects competing writes to that row. The lock lasts until commit or
 * disconnect/rollback, so there is no process-local mutex or expiring lease
 * that a slow worker can outlive. last_started_at fences older invocations.
 * Raw + staging + snapshots + both season heads commit atomically. On failure,
 * the old publication survives. Unknown COMMIT outcomes are never auto-retried.
 * Content hashes exclude retrieval timestamps; unchanged seasons keep their
 * snapshots/timestamps. Historical snapshots are retained (no retention job).
 */
import { createHash, randomUUID } from "node:crypto";
import {
  connectionConfig,
  MotherDuckError,
  type ClientFactory,
  type Environment,
  type SqlClient,
} from "./motherduck";
import {
  NFL_APP_SEASONS,
  NFL_LICENSE,
  MAX_NFL_BYTES,
  NflError,
  nflLoadPlan,
  validateNflSeason,
  type NflLoadPlan,
  type NflRow,
} from "./nflread";
import { transformNflSeason, validateNflDataset } from "./nfl-transform";
import type { NflDataset, NflSource } from "./nfl-types";

export const NFL_SCHEMA = '"my_db"."nfl"';
const table = (name: string) => `${NFL_SCHEMA}."${name}"`;
export const NFL_SQL = {
  migrate: [
    `CREATE SCHEMA IF NOT EXISTS ${NFL_SCHEMA}`,
    `CREATE TABLE IF NOT EXISTS ${table("import_lock")} (singleton INTEGER PRIMARY KEY CHECK(singleton=1), epoch BIGINT NOT NULL, last_started_at TIMESTAMPTZ NOT NULL)`,
    `INSERT INTO ${table("import_lock")} VALUES (1, 0, TIMESTAMPTZ '1970-01-01') ON CONFLICT DO NOTHING`,
    `CREATE TABLE IF NOT EXISTS ${table("raw_sources")} (run_id VARCHAR, source_name VARCHAR, season INTEGER, url VARCHAR NOT NULL, retrieved_at VARCHAR NOT NULL, row_count BIGINT NOT NULL, source_hash VARCHAR NOT NULL, PRIMARY KEY(run_id, source_name, season))`,
    `CREATE TABLE IF NOT EXISTS ${table("raw_rows")} (run_id VARCHAR NOT NULL, source_name VARCHAR NOT NULL, season INTEGER NOT NULL, payload JSON NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS ${table("staging_batches")} (snapshot_id VARCHAR PRIMARY KEY, season INTEGER NOT NULL, payload JSON NOT NULL)`,
    ...["players", "teams", "games"].map(
      (kind) =>
        `CREATE TABLE IF NOT EXISTS ${table(`staging_${kind}`)} (snapshot_id VARCHAR, season INTEGER NOT NULL, id VARCHAR, payload JSON NOT NULL, PRIMARY KEY(snapshot_id,id))`,
    ),
    `CREATE TABLE IF NOT EXISTS ${table("analytics_snapshots")} (snapshot_id VARCHAR PRIMARY KEY, run_id VARCHAR NOT NULL, season INTEGER NOT NULL, content_hash VARCHAR NOT NULL, dataset_json VARCHAR NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS ${table("analytics_head")} (season INTEGER PRIMARY KEY, snapshot_id VARCHAR NOT NULL)`,
  ],
  guard: `UPDATE ${table("import_lock")} SET epoch=epoch+1, last_started_at=CAST($1 AS TIMESTAMPTZ) WHERE singleton=1 AND last_started_at <= CAST($1 AS TIMESTAMPTZ) RETURNING epoch`,
  head: `SELECT s.content_hash, s.dataset_json, s.snapshot_id FROM ${table("analytics_head")} h JOIN ${table("analytics_snapshots")} s USING(snapshot_id) WHERE h.season=$1`,
  publish: `INSERT INTO ${table("analytics_head")} VALUES ($1,$2) ON CONFLICT(season) DO UPDATE SET snapshot_id=excluded.snapshot_id`,
};

const REQUIRED_COLUMNS: Record<string, string[]> = {
  players: [
    "gsis_id",
    "display_name",
    "height",
    "weight",
    "college_name",
    "headshot",
  ],
  rosters: [
    "season",
    "gsis_id",
    "smart_id",
    "esb_id",
    "team",
    "position",
    "full_name",
    "week",
    "status",
    "jersey_number",
  ],
  schedules: [
    "season",
    "game_id",
    "game_type",
    "week",
    "gameday",
    "home_team",
    "away_team",
    "home_score",
    "away_score",
  ],
  teams: [
    "team_abbr",
    "team_name",
    "team_conf",
    "team_division",
    "team_logo_espn",
  ],
  player_stats: [
    "season",
    "season_type",
    "player_id",
    "player_display_name",
    "position",
    "recent_team",
    "games",
    "passing_yards",
    "passing_tds",
    "passing_interceptions",
    "rushing_yards",
    "rushing_tds",
    "receiving_yards",
    "receiving_tds",
    "receptions",
    "targets",
    "fantasy_points",
  ],
};

// Retain full upstream rows natively, but only send fields needed for the public
// projection over PG. In particular, stats assets have >150 unused columns.
const CURATION_COLUMNS: Record<string, string[]> = {
  ...REQUIRED_COLUMNS,
  players: [...REQUIRED_COLUMNS.players, "position"],
  rosters: [
    ...REQUIRED_COLUMNS.rosters,
    "height",
    "weight",
    "college",
    "headshot_url",
  ],
  player_stats: [...REQUIRED_COLUMNS.player_stats, "headshot_url"],
  teams: [...REQUIRED_COLUMNS.teams, "team_logo_wikipedia"],
};
function curationJson(name: string, column = "payload") {
  return `CAST(json_object(${CURATION_COLUMNS[name].map((key) => `'${key}',json_extract(${column},'$.${key}')`).join(",")}) AS VARCHAR)`;
}

export interface NflImportResult {
  runId: string;
  published: {
    season: number;
    snapshotId: string;
    players: number;
    teams: number;
    games: number;
    updatedAt: string;
    sources: NflSource[];
  }[];
  unchanged: number[];
  unavailable: number[];
}
function conflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; message?: string };
  return (
    ["40001", "40P01", "23505"].includes(e.code ?? "") ||
    /transaction conflict|conflict on (?:update|tuple)|conflict on writing|write-write conflict|duplicate key/i.test(
      e.message ?? "",
    )
  );
}
function decode(value: unknown): NflRow {
  const row: unknown = typeof value === "string" ? JSON.parse(value) : value;
  if (!row || typeof row !== "object" || Array.isArray(row))
    throw new NflError("INVALID_IMPORT");
  return row as NflRow;
}
/** Availability probes are unauthenticated and only use catalog-built URLs.
 * 404 alone means unavailable. Timeouts, rate limits and 5xx fail the run. */
export async function probeNflSource(plan: NflLoadPlan): Promise<boolean> {
  const response = await fetch(plan.url, {
    method: "HEAD",
    redirect: "follow",
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (response.status === 404) return false;
  if (!response.ok) throw new NflError("SOURCE_UNAVAILABLE");
  return true;
}

export function createNflStore(
  options: {
    environment?: Environment;
    clientFactory?: ClientFactory;
    probe?: (plan: NflLoadPlan) => Promise<boolean>;
    now?: () => Date;
  } = {},
) {
  const now = options.now ?? (() => new Date());
  async function operation<T>(
    work: (client: SqlClient) => Promise<T>,
  ): Promise<T> {
    const config = connectionConfig(options.environment);
    if (config.database !== "my_db") throw new NflError("NOT_CONFIGURED");
    let client: SqlClient | undefined;
    try {
      // A dedicated connection is deliberately closed even on timeout/unknown
      // commit, never returned to a pool with a possibly active transaction.
      if (options.clientFactory) client = await options.clientFactory(config);
      else {
        const pg = new (await import("pg")).Client({
          ...config,
          application_name: "ambiance-nfl",
        });
        // pg also emits socket failures between queries. Do not crash the
        // process or print driver details; its next query rejects as unhealthy.
        pg.on("error", () => {});
        client = pg;
      }
      await client.connect();
      return await work(client);
    } catch (error) {
      if (error instanceof NflError) throw error;
      throw new NflError(
        conflict(error) ? "IMPORT_CONFLICT" : "BACKEND_UNAVAILABLE",
        conflict(error) ? 409 : 503,
      );
    } finally {
      await client?.end().catch(() => {});
    }
  }

  return {
    async getDataset(season?: number): Promise<NflDataset | null> {
      if (season !== undefined) validateNflSeason(season);
      try {
        return await operation(async (client) => {
          const exists = await client.query(
            "SELECT 1 FROM information_schema.tables WHERE table_catalog='my_db' AND table_schema='nfl' AND table_name='analytics_head'",
          );
          if (!exists.rows.length) return null;
          // One statement observes the payload and available-season list from the
          // same committed snapshot; no torn heads during publication.
          const { rows } = await client.query(
            `SELECT s.dataset_json,
            (SELECT CAST(to_json(list(season ORDER BY season DESC)) AS VARCHAR) FROM ${table("analytics_head")}) AS seasons
            FROM ${table("analytics_head")} h JOIN ${table("analytics_snapshots")} s USING(snapshot_id)
            WHERE h.season = COALESCE(CAST($1 AS INTEGER), (SELECT max(season) FROM ${table("analytics_head")}))`,
            [season ?? null],
          );
          if (!rows[0]) return null;
          const json = String(rows[0].dataset_json);
          if (Buffer.byteLength(json) > MAX_NFL_BYTES)
            throw new NflError("BACKEND_UNAVAILABLE");
          // PG endpoint returns DuckDB LIST either as JSON text or an array.
          const seasons =
            typeof rows[0].seasons === "string"
              ? JSON.parse(rows[0].seasons)
              : rows[0].seasons;
          return validateNflDataset({ ...decode(json), seasons });
        });
      } catch (error) {
        if (
          (error instanceof MotherDuckError || error instanceof NflError) &&
          error.code === "NOT_CONFIGURED"
        )
          return null;
        throw new NflError("BACKEND_UNAVAILABLE");
      }
    },

    async importSeasons(
      input: readonly number[] = NFL_APP_SEASONS,
    ): Promise<NflImportResult> {
      if (
        !input.length ||
        input.length > 2 ||
        new Set(input).size !== input.length
      )
        throw new NflError("INVALID_IMPORT", 400);
      const seasons = input.map(validateNflSeason).sort();
      const startedAt = now().toISOString(); // BEFORE connection/any async work
      const startedMs = Date.now();
      const runId = randomUUID();
      const result: NflImportResult = {
        runId,
        published: [],
        unchanged: [],
        unavailable: [],
      };
      return operation(async (client) => {
        for (const sql of NFL_SQL.migrate) await client.query(sql);
        await client.query("BEGIN TRANSACTION");
        let commitAttempted = false;
        try {
          if (!(await client.query(NFL_SQL.guard, [startedAt])).rows.length)
            throw new NflError("IMPORT_CONFLICT", 409);
          const checkDeadline = () => {
            if (Date.now() - startedMs > 210_000)
              throw new NflError("SOURCE_UNAVAILABLE");
          };
          const land = async (plan: NflLoadPlan) => {
            checkDeadline();
            const columns = (
              await client.query(`DESCRIBE ${plan.sql}`)
            ).rows.map((r) => String(r.column_name));
            if (
              REQUIRED_COLUMNS[plan.name].some(
                (name) => !columns.includes(name),
              )
            )
              throw new NflError("INVALID_IMPORT");
            // One bulk scan, persisted before curation. Cap hostile/schema-broken
            // sources at 50,001 rows and reject; never silently truncate a season.
            await client.query(
              `INSERT INTO ${table("raw_rows")} SELECT CAST($1 AS VARCHAR),CAST($2 AS VARCHAR),CAST($3 AS INTEGER),to_json(r) FROM (${plan.sql} LIMIT 50001) r`,
              [runId, plan.name, plan.season ?? 0],
            );
            const { rows } = await client.query(
              `SELECT count(*) AS n, CAST(bit_xor(hash(CAST(payload AS VARCHAR))) AS VARCHAR) AS fingerprint FROM ${table("raw_rows")} WHERE run_id=$1 AND source_name=$2 AND season=$3`,
              [runId, plan.name, plan.season ?? 0],
            );
            const count = Number(rows[0].n);
            if (!Number.isSafeInteger(count) || count > 50000 || count < 1)
              throw new NflError("INVALID_IMPORT");
            const retrievedAt = now().toISOString();
            const source: NflSource = {
              name: `NFLverse ${plan.name}`,
              url: plan.url,
              rows: count,
              retrievedAt,
              license: NFL_LICENSE,
            };
            const fingerprint = String(rows[0].fingerprint);
            await client.query(
              `INSERT INTO ${table("raw_sources")} VALUES ($1,$2,$3,$4,$5,$6,$7)`,
              [
                runId,
                plan.name,
                plan.season ?? 0,
                plan.url,
                retrievedAt,
                count,
                fingerprint,
              ],
            );
            return { source, fingerprint };
          };
          const read = async (
            name: string,
            season: number,
            limit: number,
          ): Promise<NflRow[]> => {
            const { rows } = await client.query(
              `SELECT ${curationJson(name)} AS row_json FROM ${table("raw_rows")} WHERE run_id=$1 AND source_name=$2 AND season=$3 LIMIT ${limit + 1}`,
              [runId, name, season],
            );
            if (rows.length > limit) throw new NflError("INVALID_IMPORT");
            return rows.map((r) => decode(r.row_json));
          };
          const sharedPlayers = await land(nflLoadPlan("players"));
          const sharedTeams = await land(nflLoadPlan("teams"));
          const teams = await read("teams", 0, 40);
          for (const season of seasons) {
            checkDeadline();
            const rosterPlan = nflLoadPlan("rosters", { season });
            if (!(await (options.probe ?? probeNflSource)(rosterPlan))) {
              result.unavailable.push(season);
              continue;
            }
            const rosterSource = await land(rosterPlan);
            const scheduleSource = await land(
              nflLoadPlan("schedules", { season }),
            );
            const statPlan = nflLoadPlan("player_stats", {
              season,
              summaryLevel: "reg",
            });
            const statSource = (await (options.probe ?? probeNflSource)(
              statPlan,
            ))
              ? await land(statPlan)
              : null;
            // Do not downgrade a previously published stats-bearing season when
            // an upstream asset temporarily disappears.
            const old = (await client.query(NFL_SQL.head, [season])).rows[0];
            if (
              old &&
              !statSource &&
              validateNflDataset(
                JSON.parse(String(old.dataset_json)),
              ).sources.some((s) => s.name === "NFLverse player_stats")
            )
              throw new NflError("SOURCE_UNAVAILABLE");
            // Only relevant biographies cross the wire; the full directory stays
            // in the raw warehouse. No N+1 or per-player SELECT/INSERT.
            const directory = (
              await client.query(
                `SELECT ${curationJson("players", "p.payload")} AS row_json FROM ${table("raw_rows")} p
              WHERE p.run_id=$1 AND p.source_name='players' AND p.season=0
              AND json_extract_string(p.payload,'$.gsis_id') IN (
                SELECT COALESCE(NULLIF(json_extract_string(payload,'$.gsis_id'),''),json_extract_string(payload,'$.player_id'))
                FROM ${table("raw_rows")} WHERE run_id=$1 AND season=$2 AND source_name IN ('rosters','player_stats')) LIMIT 4001`,
                [runId, season],
              )
            ).rows.map((r) => decode(r.row_json));
            if (directory.length > 4000) throw new NflError("INVALID_IMPORT");
            const metadata = [
              sharedPlayers,
              sharedTeams,
              rosterSource,
              scheduleSource,
              ...(statSource ? [statSource] : []),
            ];
            const dataset = transformNflSeason({
              season,
              players: directory,
              teams,
              rosters: await read("rosters", season, 5000),
              schedules: await read("schedules", season, 400),
              playerStats: statSource
                ? await read("player_stats", season, 4000)
                : [],
              sources: metadata.map((m) => m.source),
              updatedAt: now().toISOString(),
            });
            const contentHash = createHash("sha256")
              .update(
                JSON.stringify({
                  version: 1,
                  season,
                  sources: metadata.map((m) => [
                    m.source.url,
                    m.source.rows,
                    m.fingerprint,
                  ]),
                  players: dataset.players,
                  teams: dataset.teams,
                  games: dataset.games,
                }),
              )
              .digest("hex");
            if (old?.content_hash === contentHash) {
              result.unchanged.push(season);
              // Remove ONLY this transaction's unpublished scratch rows, never
              // previous public snapshots or any application-private data.
              for (const name of ["raw_rows", "raw_sources"])
                await client.query(
                  `DELETE FROM ${table(name)} WHERE run_id=$1 AND season=$2`,
                  [runId, season],
                );
              continue;
            }
            const snapshotId = `${season}:${runId}`;
            // PG endpoint cannot infer parameterized json_each result types.
            // Bind one bounded batch, then expand a typed native JSON column.
            await client.query(
              `INSERT INTO ${table("staging_batches")} VALUES ($1,$2,$3)`,
              [snapshotId, season, JSON.stringify(dataset)],
            );
            for (const kind of ["players", "teams", "games"] as const) {
              await client.query(
                `INSERT INTO ${table(`staging_${kind}`)} SELECT b.snapshot_id,b.season,json_extract_string(j.value,'$.id'),j.value FROM ${table("staging_batches")} b, LATERAL json_each(b.payload,'$.${kind}') j WHERE b.snapshot_id=$1`,
                [snapshotId],
              );
            }
            await client.query(
              `INSERT INTO ${table("analytics_snapshots")} VALUES ($1,$2,$3,$4,$5)`,
              [snapshotId, runId, season, contentHash, JSON.stringify(dataset)],
            );
            await client.query(NFL_SQL.publish, [season, snapshotId]);
            result.published.push({
              season,
              snapshotId,
              players: dataset.players.length,
              teams: dataset.teams.length,
              games: dataset.games.length,
              updatedAt: dataset.updatedAt,
              sources: dataset.sources,
            });
          }
          if (!result.published.length)
            for (const name of ["raw_rows", "raw_sources"])
              await client.query(`DELETE FROM ${table(name)} WHERE run_id=$1`, [
                runId,
              ]);
          checkDeadline();
          commitAttempted = true;
          await client.query("COMMIT");
          return result;
        } catch (error) {
          // A timed-out query may still execute: close the socket rather than
          // enqueueing rollback behind it. Server disconnect aborts transactions.
          if (!commitAttempted && error instanceof NflError)
            await client.query("ROLLBACK").catch(() => {});
          throw error;
        }
      });
    },
  };
}
