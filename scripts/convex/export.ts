/** Build immutable Convex read models from a validated local DuckDB snapshot. No remote writes. */
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { once } from "node:events";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { DuckDBInstance, type DuckDBValue } from "@duckdb/node-api";
import { createNflStore } from "../../src/lib/nfl-store";
import {
  relevantMetrics,
  contextMetrics,
} from "../../src/lib/football/position-metrics";
import { ADDITIVE_KEYS } from "../../src/lib/football/sql";
import { metricRows } from "../../src/lib/football/history";
import { passerRating } from "../../src/lib/football/parse";
import { QUESTION_METRICS } from "../../src/lib/nfl-question-catalog";
import {
  compactName,
  statisticsKey,
  type SeasonView,
  type PlayerHistoryView,
  type PlayerDetailView,
  type StatisticRow,
} from "../../src/lib/convex-model";
import type {
  FootballMetric,
  GameProfile,
  NflGame,
  NflSource,
} from "../../src/lib/nfl-types";

const [snapshot, receiptPath, outArg] = process.argv.slice(2);
if (!snapshot || !receiptPath || !outArg)
  throw new Error(
    "Usage: export.ts <my_db.duckdb> <validation.json> <output-directory>",
  );
const receipt = JSON.parse(await readFile(receiptPath, "utf8"));
if (receipt.status !== "passed" || !/^[a-f0-9]{24}$/.test(receipt.publication))
  throw new Error("A passed publication receipt is required");
const hash = createHash("sha256");
for await (const b of createReadStream(snapshot)) hash.update(b);
const snapshotSha256 = hash.digest("hex");
const out = resolve(outArg);
await mkdir(out, { recursive: true });
await rm(`${out}/manifest.json`, { force: true });
const publication = `${receipt.publication}-convex-v1`;
const stream = createWriteStream(`${out}/records.jsonl`);
let records = 0,
  compressedBytes = 0,
  rawBytes = 0;
const counts = { views: 0, names: 0, aliases: 0 };
async function record(value: unknown) {
  const line = JSON.stringify(value) + "\n";
  if (!stream.write(line)) await once(stream, "drain");
  records++;
}
async function save(key: string, value: unknown) {
  const raw = Buffer.from(JSON.stringify(value));
  if (raw.length > 8 * 1024 * 1024)
    throw new Error(`Projection too large: ${key}`);
  const data = gzipSync(raw, { level: 9 });
  if (data.length > 900_000)
    throw new Error(`Compressed document too large: ${key}`);
  compressedBytes += data.length;
  rawBytes += raw.length;
  counts.views++;
  await record({
    table: "views",
    key,
    data: data.toString("base64"),
    rawBytes: raw.length,
    sha256: createHash("sha256").update(data).digest("hex"),
  });
}
const instance = await DuckDBInstance.create(snapshot, {
  access_mode: "READ_ONLY",
  threads: "2",
});
const db = await instance.connect();
const rows = async (sql: string, values?: unknown[]) =>
  (
    await db.runAndReadAll(sql, values as DuckDBValue[] | undefined)
  ).getRowObjectsJson() as Record<string, unknown>[];
const decode = <T>(v: unknown): T =>
  typeof v === "string" ? JSON.parse(v) : (v as T);
const store = createNflStore({
  environment: {
    AMBIANCE_MOTHERDUCK_HOST: "pg.us-east-1-aws.motherduck.com",
    AMBIANCE_MOTHERDUCK_DATABASE: "my_db",
    AMBIANCE_MOTHERDUCK_TOKEN: "local-snapshot-only",
  },
  clientFactory: () => ({
    connect: async () => {},
    end: async () => {},
    query: async (sql, values) => ({ rows: await rows(sql, values) }),
  }),
});
try {
  const official = await rows(
    "SELECT count(*) n FROM football_staging.season_player_stats",
  );
  if (Number(official[0].n))
    throw new Error(
      "This exporter requires the NFLverse weekly-fact publication, not legacy ESPN season summaries",
    );
  const sources = await store.getDataSources();
  const available = await store.getAvailableSeasons();
  const seasonViews: SeasonView[] = [];
  const histories = new Map<string, PlayerHistoryView>();
  const teamYears = new Map<string, number[]>();
  const careerRows = await rows(
    `SELECT player_id,category,key,any_value(label) AS label,sum(value) AS value FROM football_analytics.player_metrics WHERE season_type=2 AND key IN (${ADDITIVE_KEYS.map((k) => `'${k}'`).join(",")}) GROUP BY player_id,category,key ORDER BY category,key`,
  );
  const careers = new Map<string, FootballMetric[]>();
  for (const r of careerRows) {
    const id = String(r.player_id);
    if (!careers.has(id)) careers.set(id, []);
    careers.get(id)!.push(...metricRows([r]));
  }
  for (const year of available) {
    const data = await store.getDataset(year);
    if (!data) throw new Error(`Missing season ${year}`);
    seasonViews.push({
      season: year,
      coverage: data.coverage ?? [],
      sources: data.sources,
      updatedAt: data.updatedAt,
    });
    await save(`players/${year}`, data.players);
    await save(`teams/${year}`, data.teams);
    await save(`games/${year}`, data.games);
    for (const p of data.players) {
      if (!histories.has(p.id))
        histories.set(p.id, {
          seasonStats: [],
          careerMetrics: careers.get(p.id) ?? [],
        });
      histories.get(p.id)!.seasonStats.push(p);
    }
    for (const t of data.teams) {
      if (!teamYears.has(t.id)) teamYears.set(t.id, []);
      teamYears.get(t.id)!.push(year);
      const profile = await store.getTeamProfile(t.id, year);
      if (!profile) throw new Error("Missing team profile");
      await save(`team/${t.id}/${year}`, profile);
    }
    const metrics = new Map<string, FootballMetric[]>();
    for (const r of await rows(
      "SELECT player_id,category,key,label,value FROM football_analytics.player_metrics WHERE season=$1 AND season_type=2 ORDER BY category,key",
      [year],
    )) {
      const id = String(r.player_id);
      if (!metrics.has(id)) metrics.set(id, []);
      metrics.get(id)!.push(...metricRows([r]));
    }
    const enrichment = new Map(
      (
        await rows(
          "SELECT player_id,metrics,sources FROM football_analytics.player_enrichment WHERE season=$1",
          [year],
        )
      ).map((r) => [
        String(r.player_id),
        {
          metrics: decode<FootballMetric[]>(r.metrics),
          sources: decode<NflSource[]>(r.sources),
        },
      ]),
    );
    const appearances = new Map<
      string,
      { game: NflGame; metrics: FootballMetric[] }[]
    >();
    for (const r of await rows(
      "SELECT p.player_id,g.payload,p.metrics FROM football_staging.game_players p JOIN football_staging.games g ON p.game_id=g.id AND p.season=g.season WHERE p.season=$1 ORDER BY g.payload->>'date',p.game_id",
      [year],
    )) {
      const id = String(r.player_id);
      if (!appearances.has(id)) appearances.set(id, []);
      appearances.get(id)!.push({
        game: decode<NflGame>(r.payload),
        metrics: decode<FootballMetric[]>(r.metrics),
      });
    }
    for (const p of data.players) {
      const core = metrics.get(p.id) ?? [];
      const extra = enrichment.get(p.id);
      const games = appearances.get(p.id) ?? [];
      if (games.length > 40)
        throw new Error(`Too many player appearances: ${p.id}/${year}`);
      const passing = [
        "completions",
        "passingAttempts",
        "passingYards",
        "passingTouchdowns",
        "interceptions",
      ].map(
        (key) =>
          core.find((m) => m.category === "passing" && m.key === key)?.value,
      );
      if (passing.every((v) => v !== undefined && v !== null)) {
        const value = passerRating(
          ...(passing as [number, number, number, number, number]),
        );
        core.push({
          category: "derived",
          key: "passerRating",
          label: "Passer rating (observed REG games)",
          value,
          displayValue: value === null ? null : value.toFixed(1),
        });
      }
      const all = [...core, ...(extra?.metrics ?? [])];
      const observedSources = [...data.sources];
      const seen = new Set(observedSources.map((s) => s.url));
      for (const s of extra?.sources ?? [])
        if (!seen.has(s.url)) {
          observedSources.push(s);
          seen.add(s.url);
        }
      const detail: PlayerDetailView = {
        metrics: [...relevantMetrics(all, p.position), ...contextMetrics(all)],
        gameStats: games.map((g) => ({
          gameId: g.game.id,
          date: g.game.date,
          season: year,
          metrics: relevantMetrics(g.metrics, p.position),
        })),
        games: games.map((g) => g.game),
        sources: observedSources,
      };
      if (detail.metrics.length || games.length)
        await save(`player/${p.id}/${year}`, detail);
    }
    for (const r of await rows(
      "SELECT id,profile FROM football_staging.games WHERE season=$1",
      [year],
    )) {
      const p = decode<GameProfile>(r.profile);
      const profile: GameProfile = {
        game: p.game,
        teams: p.teams,
        playerStats: p.playerStats.map((row) => ({
          ...row,
          metrics: relevantMetrics(row.metrics, row.player.position),
        })),
        teamStats: p.teamStats,
        plays: p.plays,
        sources: p.sources,
      };
      if (profile.plays.length > 1000 || profile.playerStats.length > 200)
        throw new Error("Game projection exceeds contract");
      await save(`game/${r.id}`, profile);
    }
    console.log(
      `Exported season ${year}: ${data.players.length} players, ${data.games.length} games`,
    );
  }
  await save("seasons", seasonViews);
  for (const [id, history] of histories) {
    await save(`history/${id}`, history);
    const names = new Set(
      history.seasonStats.flatMap((p) => [
        compactName(p.name),
        ...p.name.split(/[^\p{L}\p{N}]+/u).map(compactName),
      ]),
    );
    await record({
      table: "names",
      playerId: id,
      searchName: [...names].filter(Boolean).join(" "),
    });
    counts.names++;
  }
  for (const [id, years] of teamYears) await save(`teamSeasons/${id}`, years);
  for (const kind of ["player", "game"] as const)
    for (const r of await rows(
      `SELECT DISTINCT alias_id,${kind}_id AS target FROM football_analytics.${kind}_aliases`,
    )) {
      await record({
        table: "aliases",
        kind,
        alias: String(r.alias_id),
        target: String(r.target),
      });
      counts.aliases++;
    }
  // Generate question observations once, preserving core vs enrichment and team/career scope.
  await db.run(
    `CREATE TEMP VIEW observations AS SELECT player_id,season,season_type,''::VARCHAR team,category,key,value FROM football_analytics.player_metrics UNION ALL SELECT p.player_id,p.season,p.season_type,upper(t.payload->>'abbreviation') team,j.value->>'category' AS category,j.value->>'key' AS key,try_cast(j.value->>'value' AS DOUBLE) AS value FROM football_staging.game_players p JOIN football_staging.teams t ON p.team_id=t.id AND p.season=t.season,json_each(p.metrics) j`,
  );
  await db.run(
    `CREATE TEMP TABLE appearances AS SELECT player_id,season,season_type,''::VARCHAR team,count(DISTINCT game_id) games FROM football_staging.game_players GROUP BY ALL UNION ALL SELECT p.player_id,p.season,p.season_type,upper(t.payload->>'abbreviation') team,count(DISTINCT p.game_id) games FROM football_staging.game_players p JOIN football_staging.teams t ON p.team_id=t.id AND p.season=t.season GROUP BY ALL`,
  );
  for (const metric of QUESTION_METRICS) {
    const years = new Map<number, Set<number>>();
    for (const career of metric.source === "enrichment"
      ? [false]
      : [false, true]) {
      const year = career ? "0" : "season";
      const numerator = `sum(value) FILTER(WHERE key='${metric.observedKey}')`;
      const denominator = metric.denominator
        ? `sum(value) FILTER(WHERE key='${metric.denominator}')`
        : "NULL";
      const aggregate =
        metric.source === "enrichment"
          ? `SELECT e.player_id,e.season,2 season_type,''::VARCHAR team,try_cast(j.value->>'value' AS DOUBLE) AS value,TRUE qualified FROM football_analytics.player_enrichment e,json_each(e.metrics) j WHERE j.value->>'key'='${metric.observedKey}'`
          : `SELECT player_id,${year} season,season_type,team,${metric.denominator ? `${numerator}/nullif(${denominator},0)*${metric.multiplier ?? 1}` : numerator} AS value,${metric.denominator ? `${denominator}>=${metric.minimumSamples ?? 1}` : "TRUE"} AS qualified FROM observations WHERE category='${metric.category}' AND key IN ('${metric.observedKey}'${metric.denominator ? `, '${metric.denominator}'` : ""}) ${career ? "AND team=''" : ""} GROUP BY player_id,${career ? "" : "season,"}season_type,team`;
      const identities = career
        ? "(SELECT * FROM football_analytics.players QUALIFY row_number() OVER(PARTITION BY id ORDER BY season DESC)=1)"
        : "football_analytics.players";
      const sql = `WITH o AS (${aggregate}),a AS (SELECT player_id,${year} season,season_type,team,sum(games) games FROM appearances ${career ? "WHERE team=''" : ""} GROUP BY player_id,${career ? "" : "season,"}season_type,team) SELECT o.*,p.name,p.position,p.season display_season,coalesce(t.payload->>'abbreviation',p.team_id) display_team,o.value/nullif(a.games,0) per_game FROM o JOIN ${identities} p ON p.id=o.player_id ${career ? "" : "AND p.season=o.season"} LEFT JOIN football_staging.teams t ON t.id=p.team_id AND t.season=p.season LEFT JOIN a ON a.player_id=o.player_id AND a.season=o.season AND a.season_type=o.season_type AND a.team=o.team WHERE isfinite(o.value) ORDER BY o.season,o.season_type,o.team,p.name,p.id`;
      const groups = new Map<string, StatisticRow[]>();
      for (const r of await rows(sql)) {
        const season = Number(r.season),
          type = Number(r.season_type);
        const key = statisticsKey(
          metric.key,
          season,
          type,
          String(r.team ?? ""),
        );
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push({
          playerId: String(r.player_id),
          name: String(r.name),
          position: String(r.position ?? "UNK"),
          team: r.display_team === null ? null : String(r.display_team),
          season: Number(r.display_season),
          value: Number(r.value),
          perGame: r.per_game === null ? null : Number(r.per_game),
          qualified: r.qualified === true,
        });
        if (season && r.team === "") {
          if (!years.has(type)) years.set(type, new Set());
          years.get(type)!.add(season);
        }
      }
      for (const [key, values] of groups) {
        if (values.length > 16000)
          throw new Error(`Statistics projection exceeds contract: ${key}`);
        await save(key, values);
      }
    }
    for (const [type, set] of years)
      await save(
        `metricSeasons/${metric.key}/${type}`,
        [...set].sort((a, b) => b - a),
      );
    console.log(`Exported statistic ${metric.key}`);
  }
  stream.end();
  await once(stream, "finish");
  const manifest = {
    format: 1,
    publication,
    snapshotSha256,
    sourcePublication: receipt.publication,
    sourceCreatedAt: receipt.created_at ?? receipt.source_retrieved_at,
    counts,
    records,
    compressedBytes,
    rawBytes,
    sources: sources.sources,
    updatedAt: sources.updatedAt,
    sourceCounts: {
      seasons: available.length,
      players: seasonViews.length
        ? Number(
            (await rows("SELECT count(*) n FROM football_analytics.players"))[0]
              .n,
          )
        : 0,
      games: Number(
        (await rows("SELECT count(*) n FROM football_staging.games"))[0].n,
      ),
    },
  };
  await writeFile(`${out}/manifest.json`, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify(manifest));
} finally {
  db.closeSync();
  instance.closeSync();
  stream.destroy();
}
