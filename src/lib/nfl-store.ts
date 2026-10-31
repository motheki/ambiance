/** Node-only, bounded native MotherDuck reads. No upstream I/O on serving paths. */
import {
  atomic,
  createConnection,
  type ClientFactory,
  type Environment,
  type SqlClient,
} from "./motherduck";
import { NflError, validateNflSeason } from "./nflread";
import type {
  Coverage,
  FootballMetric,
  GameProfile,
  NflDataset,
  NflDirectory,
  NflGame,
  NflPlayer,
  NflSource,
  NflTeam,
  PlayerProfile,
  PlayerSearchInput,
  PlayerSearchResult,
  TeamProfile,
} from "./nfl-types";
import { footballId, footballTeamId } from "./football/ids";
import { ANALYTICS, STAGE } from "./football/sql";
import { passerRating } from "./football/parse";
import { contextMetrics, relevantMetrics } from "./football/position-metrics";
import { normalizePlayerSearch, playerSearchPlan } from "./football/queries";
import {
  CAREER_METRICS_SQL,
  PLAYER_SEASONS_SQL,
  PLAYER_GAMES_SQL,
  TEAM_HISTORY_SQL,
  metricRows,
  recordMetrics,
} from "./football/history";
const decode = <T>(value: unknown): T =>
  typeof value === "string" ? (JSON.parse(value) as T) : (value as T);
const players = (rows: Record<string, unknown>[]) =>
  rows.map((row) =>
    Object.assign(
      {
        games: null,
        passingYards: null,
        passingTds: null,
        interceptions: null,
        rushingYards: null,
        rushingTds: null,
        receivingYards: null,
        receivingTds: null,
        receptions: null,
        targets: null,
      },
      decode<NflPlayer>(row.payload),
    ),
  );
export function createNflStore(
  options: { environment?: Environment; clientFactory?: ClientFactory } = {},
) {
  const operation = createConnection(options);
  // Catalog results live only for this transaction, never across publications.
  const capabilities = new WeakMap<SqlClient, Set<string>>();
  async function hasAnalyticsTable(client: SqlClient, table: string) {
    if (!capabilities.has(client)) await ready(client);
    return capabilities.get(client)?.has(table) ?? false;
  }
  async function ready(client: SqlClient) {
    const known = capabilities.get(client);
    if (known) return known.has("players");
    const { rows } = await client.query(
      `SELECT count(*) FILTER (WHERE table_name='players') AS count,to_json(list(table_name)) AS tables FROM duckdb_tables() WHERE database_name='my_db' AND schema_name='football_analytics'`,
    );
    const exists = Number(rows[0]?.count) === 1;
    capabilities.set(
      client,
      new Set(
        rows[0]?.tables
          ? (decode<string[]>(rows[0].tables) ?? [])
          : exists
            ? ["players"]
            : [],
      ),
    );
    return exists;
  }
  async function seasons(client: SqlClient): Promise<number[]> {
    if (!(await ready(client))) return [];
    const relation = capabilities.get(client)?.has("season_catalog")
      ? `${ANALYTICS}.season_catalog`
      : `(SELECT season FROM ${STAGE}.games UNION ALL SELECT season FROM ${ANALYTICS}.players)`;
    return (
      await client.query(
        `SELECT DISTINCT season FROM ${relation} ORDER BY season DESC LIMIT 110`,
      )
    ).rows.map((r) => Number(r.season));
  }
  async function selected(client: SqlClient, season?: number) {
    const available = await seasons(client);
    return {
      available,
      season:
        season === undefined
          ? available[0]
          : available.includes(season)
            ? season
            : undefined,
    };
  }
  async function coverage(
    client: SqlClient,
    season: number,
  ): Promise<Coverage[]> {
    return (
      await client.query(
        `SELECT * FROM ${STAGE}.coverage WHERE season=$1 ORDER BY season_type LIMIT 3`,
        [season],
      )
    ).rows.map((r) => ({
      season: Number(r.season),
      seasonType: Number(r.season_type),
      status: String(r.status) as Coverage["status"],
      expectedGames:
        r.expected_games === null ? null : Number(r.expected_games),
      importedGames: Number(r.imported_games),
      gamesWithBoxscore: Number(r.games_with_boxscore),
      gamesWithPlays: Number(r.games_with_plays),
    }));
  }
  async function sources(
    client: SqlClient,
    season: number,
  ): Promise<NflSource[]> {
    if (await hasAnalyticsTable(client, "season_catalog")) {
      const catalog = (
        await client.query(
          `SELECT sources FROM ${ANALYTICS}.season_catalog WHERE season=$1 LIMIT 1`,
          [season],
        )
      ).rows[0];
      if (catalog) return decode<NflSource[]>(catalog.sources);
    }
    const row = (
      await client.query(
        `SELECT profile->'sources' AS sources FROM ${STAGE}.games WHERE season=$1 ORDER BY observed_at DESC,id LIMIT 1`,
        [season],
      )
    ).rows[0];
    return row ? decode<NflSource[]>(row.sources) : [];
  }
  async function playerMetrics(
    client: SqlClient,
    id: string,
    season: number,
  ): Promise<FootballMetric[]> {
    return (
      await client.query(
        `SELECT category,key,label,value FROM ${ANALYTICS}.player_metrics WHERE season=$1 AND player_id=$2 AND season_type=2 ORDER BY category,key LIMIT 200`,
        [season, id],
      )
    ).rows.map((r) => ({
      category: String(r.category),
      key: String(r.key),
      label: String(r.label),
      value: r.value === null ? null : Number(r.value),
      displayValue: r.value === null ? null : String(r.value),
    }));
  }
  const scoped = <T>(work: (client: SqlClient) => Promise<T>) =>
    operation(async (client, database) => {
      if (database !== "my_db") throw new NflError("INVALID_DATABASE");
      try {
        return await atomic(client, () => work(client));
      } finally {
        capabilities.delete(client);
      }
    });
  return {
    getAvailableSeasons: () => scoped(seasons),
    /** Source receipts are loaded only by the attribution page, independently of profiles. */
    async getDataSources(): Promise<{
      sources: NflSource[];
      updatedAt: string | null;
    }> {
      return scoped(async (client) => {
        const inventory = await client.query(
          "SELECT count(*) AS count FROM duckdb_tables() WHERE database_name='my_db' AND schema_name='nflverse_meta' AND table_name='assets'",
        );
        if (!Number(inventory.rows[0]?.count))
          return { sources: [], updatedAt: null };
        const { rows } = await client.query(
          `SELECT repository,family,min(source_url) AS url,max(retrieved_at)::VARCHAR AS retrieved_at,
            sum(rows) AS rows,license->>'id' AS license
          FROM my_db.nflverse_meta.assets GROUP BY repository,family,license->>'id'
          ORDER BY repository,family LIMIT 201`,
        );
        if (rows.length > 200) throw new NflError("PROJECTION_LIMIT");
        const receipts = rows.map((row) => ({
          name: `${row.repository} · ${String(row.family).replaceAll("_", " ")}`,
          url: String(row.url).replace(
            /\/releases\/download\/([^/]+)\/.*$/,
            "/releases/tag/$1",
          ),
          retrievedAt: String(row.retrieved_at),
          rows: Number(row.rows),
          license: String(row.license),
        }));
        return {
          sources: receipts,
          updatedAt:
            receipts
              .map((r) => r.retrievedAt)
              .sort()
              .at(-1) ?? null,
        };
      });
    },
    async getTeams(season: number): Promise<NflTeam[]> {
      validateNflSeason(season);
      return scoped(async (client) => {
        if (!(await ready(client))) return [];
        const { rows } = await client.query(
          `SELECT payload FROM ${STAGE}.teams WHERE season=$1 ORDER BY id LIMIT 65`,
          [season],
        );
        if (rows.length > 64) throw new NflError("PROJECTION_LIMIT");
        return rows.map((row) => decode<NflTeam>(row.payload));
      });
    },
    async getTeam(id: string, season: number): Promise<NflTeam | null> {
      id = footballTeamId(id);
      validateNflSeason(season);
      return scoped(async (client) => {
        if (!(await ready(client))) return null;
        const row = (
          await client.query(
            `SELECT payload FROM ${STAGE}.teams WHERE id=$1 AND season=$2 LIMIT 1`,
            [id, season],
          )
        ).rows[0];
        return row ? decode<NflTeam>(row.payload) : null;
      });
    },
    async getDirectory(
      requested?: number,
      kind: "teams" | "games" = "games",
    ): Promise<NflDirectory | null> {
      if (requested !== undefined) validateNflSeason(requested);
      return scoped(async (client) => {
        const { season, available } = await selected(client, requested);
        if (season === undefined) return null;
        const teams = await client.query(
          `SELECT payload FROM ${STAGE}.teams WHERE season=$1 ORDER BY id LIMIT 65`,
          [season],
        );
        const games =
          kind === "games"
            ? await client.query(
                `SELECT payload FROM ${STAGE}.games WHERE season=$1 ORDER BY payload->>'date',id LIMIT 601`,
                [season],
              )
            : { rows: [] };
        if (teams.rows.length > 64 || games.rows.length > 600)
          throw new NflError("PROJECTION_LIMIT");
        return {
          season,
          seasons: available,
          teams: teams.rows.map((row) => decode<NflTeam>(row.payload)),
          games: games.rows.map((row) => decode<NflGame>(row.payload)),
          coverage: await coverage(client, season),
          sources: await sources(client, season),
        };
      });
    },
    getCoverage: (season: number) => {
      validateNflSeason(season);
      return scoped((c) => coverage(c, season));
    },
    async getDataset(requested?: number): Promise<NflDataset | null> {
      if (requested !== undefined) validateNflSeason(requested);
      return scoped(async (client) => {
        const { season, available } = await selected(client, requested);
        if (season === undefined) return null;
        // One exclusive PG checkout owns this snapshot transaction. pg cannot
        // execute these in parallel; explicit sequencing also supports pg 9.
        const p = await client.query(
          `SELECT payload FROM ${ANALYTICS}.players WHERE season=$1 ORDER BY name_key,id LIMIT 4001`,
          [season],
        );
        const t = await client.query(
          `SELECT payload FROM ${STAGE}.teams WHERE season=$1 ORDER BY id LIMIT 65`,
          [season],
        );
        const g = await client.query(
          `SELECT payload FROM ${STAGE}.games WHERE season=$1 ORDER BY payload->>'date',id LIMIT 601`,
          [season],
        );
        const source = await sources(client, season);
        const stamp = await client.query(
          `SELECT max(observed_at)::VARCHAR AS updated_at FROM ${STAGE}.games WHERE season=$1`,
          [season],
        );
        if (p.rows.length > 4000 || t.rows.length > 64 || g.rows.length > 600)
          throw new NflError("PROJECTION_LIMIT");
        return {
          schemaVersion: 1,
          season,
          seasons: available,
          updatedAt: String(stamp.rows[0]?.updated_at ?? ""),
          players: players(p.rows),
          teams: t.rows.map((r) => decode<NflTeam>(r.payload)),
          games: g.rows.map((r) => decode<NflGame>(r.payload)),
          sources: source,
          coverage: await coverage(client, season),
        };
      });
    },
    async searchPlayers(input: PlayerSearchInput): Promise<PlayerSearchResult> {
      const normalized = normalizePlayerSearch(input);
      return scoped(async (client) => {
        const { season } = await selected(client, normalized.season);
        if (season === undefined)
          return { players: [], total: 0, hasMore: false };
        const plan = playerSearchPlan(normalized, season);
        const count = await client.query(plan.countSql, plan.countParams);
        const page = await client.query(plan.pageSql, plan.pageParams);
        const total = Number(count.rows[0]?.total ?? 0);
        return {
          players: players(page.rows),
          total,
          hasMore: normalized.offset + page.rows.length < total,
        };
      });
    },
    async getPlayerProfile(
      id: string,
      requested?: number,
    ): Promise<PlayerProfile | null> {
      footballId(id);
      if (requested !== undefined) validateNflSeason(requested);
      return scoped(async (client) => {
        if (!(await ready(client))) return null;
        let history = await client.query(PLAYER_SEASONS_SQL, [id]);
        if (
          !history.rows.length &&
          (await hasAnalyticsTable(client, "player_aliases"))
        ) {
          const aliases = await client.query(
            `SELECT DISTINCT player_id FROM ${ANALYTICS}.player_aliases WHERE alias_id=$1 LIMIT 2`,
            [id],
          );
          if (aliases.rows.length === 1) {
            id = String(aliases.rows[0].player_id);
            history = await client.query(PLAYER_SEASONS_SQL, [id]);
          }
        }
        if (history.rows.length > 110) throw new NflError("PROJECTION_LIMIT");
        const years = history.rows.map((r) => Number(r.season));
        const season =
          requested !== undefined && years.includes(requested)
            ? requested
            : years[0];
        if (season === undefined) return null;
        const row = history.rows.find((r) => Number(r.season) === season)!;
        const player = players([row])[0];
        const games = await client.query(
          `SELECT payload FROM ${STAGE}.games WHERE season=$1 AND id IN (SELECT game_id FROM ${STAGE}.game_players WHERE player_id=$2 AND season=$1) ORDER BY payload->>'date',id LIMIT 40`,
          [season, id],
        );
        const appearances = await client.query(PLAYER_GAMES_SQL, [id, season]);
        const career = await client.query(CAREER_METRICS_SQL, [id]);
        if (appearances.rows.length > 40 || career.rows.length > 200)
          throw new NflError("PROJECTION_LIMIT");
        const gameStats = appearances.rows.map((r) => {
          const metrics = decode<FootballMetric[]>(r.metrics);
          if (metrics.length > 200) throw new NflError("PROJECTION_LIMIT");
          return {
            gameId: String(r.game_id),
            date: String(r.date),
            season: Number(r.season),
            metrics: relevantMetrics(metrics, player.position),
          };
        });
        const official = (
          await client.query(
            `SELECT metrics,source_url,observed_at::VARCHAR AS observed_at FROM ${STAGE}.season_player_stats WHERE season=$1 AND season_type=2 AND player_id=$2 LIMIT 1`,
            [season, id],
          )
        ).rows[0];
        const observedSources = (
          await client.query(
            `SELECT profile->'sources' AS sources FROM ${STAGE}.games WHERE season=$1 AND id IN (SELECT game_id FROM ${STAGE}.game_players WHERE player_id=$2 AND season=$1) ORDER BY observed_at DESC,id LIMIT 1`,
            [season, id],
          )
        ).rows[0];
        const provenance: NflSource[] = observedSources
          ? decode<NflSource[]>(observedSources.sources)
          : await sources(client, season);
        const metrics = await playerMetrics(client, id, season);
        const passing = [
          "completions",
          "passingAttempts",
          "passingYards",
          "passingTouchdowns",
          "interceptions",
        ].map(
          (key) =>
            metrics.find((m) => m.category === "passing" && m.key === key)
              ?.value,
        );
        if (passing.every((v) => v !== undefined && v !== null)) {
          const rating = passerRating(
            ...(passing as [number, number, number, number, number]),
          );
          metrics.push({
            category: "derived",
            key: "passerRating",
            label: "Passer rating (observed REG games)",
            value: rating,
            displayValue: rating === null ? null : rating.toFixed(1),
          });
        }
        if (official) {
          metrics.push(
            ...decode<FootballMetric[]>(official.metrics).map((m) => ({
              ...m,
              category: `season:${m.category}`,
              label: `ESPN season: ${m.label}`,
            })),
          );
          provenance.push({
            name: "ESPN athlete season statistics",
            url: String(official.source_url),
            retrievedAt: String(official.observed_at),
            rows: decode<FootballMetric[]>(official.metrics).length,
            license:
              "ESPN upstream observations; no redistribution license asserted.",
          });
        }
        if (await hasAnalyticsTable(client, "player_enrichment")) {
          const enrichment = (
            await client.query(
              `SELECT metrics,sources FROM ${ANALYTICS}.player_enrichment WHERE player_id=$1 AND season=$2 LIMIT 1`,
              [id, season],
            )
          ).rows[0];
          if (enrichment) {
            const extra = decode<FootballMetric[]>(enrichment.metrics);
            if (extra.length > 200) throw new NflError("PROJECTION_LIMIT");
            // These include non-additive rates and career draft/combine context.
            // Never feed them into the additive career query above.
            metrics.push(...extra);
            const seen = new Set(provenance.map((source) => source.url));
            for (const source of decode<NflSource[]>(enrichment.sources)) {
              if (!seen.has(source.url)) provenance.push(source);
              seen.add(source.url);
            }
          }
        }
        return {
          player,
          ...(requested !== undefined && requested !== season
            ? { seasonFallback: { requested, selected: season } }
            : {}),
          seasons: years,
          seasonStats: players(history.rows),
          gameStats,
          careerMetrics: relevantMetrics(
            metricRows(career.rows),
            player.position,
          ),
          careerCoverage: "partial",
          metrics: [
            ...relevantMetrics(metrics, player.position),
            ...contextMetrics(metrics),
          ],
          games: games.rows.map((r) => decode<NflGame>(r.payload)),
          coverage: await coverage(client, season),
          sources: provenance,
        };
      });
    },
    async getTeamProfile(
      id: string,
      requested?: number,
    ): Promise<TeamProfile | null> {
      id = footballTeamId(id);
      if (requested !== undefined) validateNflSeason(requested);
      return scoped(async (client) => {
        if (!(await ready(client))) return null;
        const records = (
          await client.query(
            `SELECT season,payload FROM ${STAGE}.teams WHERE id=$1 ORDER BY season DESC LIMIT 111`,
            [id],
          )
        ).rows;
        if (records.length > 110) throw new NflError("PROJECTION_LIMIT");
        const row =
          records.find((r) => Number(r.season) === requested) ?? records[0];
        if (!row) return null;
        const season = Number(row.season);
        const teamScoped = await hasAnalyticsTable(client, "team_players");
        const p = await client.query(
          teamScoped
            ? `SELECT payload FROM ${ANALYTICS}.team_players WHERE team_id=$1 AND season=$2 ORDER BY payload->>'name',player_id LIMIT 201`
            : `SELECT payload FROM ${ANALYTICS}.players WHERE team_id=$1 AND season=$2 ORDER BY name_key,id LIMIT 201`,
          [id, season],
        );
        if (p.rows.length > 200) throw new NflError("PROJECTION_LIMIT");
        const g = await client.query(
          `SELECT payload FROM ${STAGE}.games WHERE season=$1 AND ((payload->>'homeTeam')=$2 OR (payload->>'awayTeam')=$2) ORDER BY payload->>'date',id LIMIT 40`,
          [season, id],
        );
        const totals = (
          await client.query(
            `SELECT games,wins,losses,ties,points_for,points_against FROM ${ANALYTICS}.team_metrics WHERE team_id=$1 AND season=$2 AND season_type=2 LIMIT 1`,
            [id, season],
          )
        ).rows[0];
        const metrics = recordMetrics(totals ?? {});
        const history = await client.query(TEAM_HISTORY_SQL, [id]);
        if (history.rows.length > 110) throw new NflError("PROJECTION_LIMIT");
        const boxscore = await client.query(
          `SELECT key,label,value FROM ${ANALYTICS}.team_boxscore_metrics WHERE team_id=$1 AND season=$2 AND season_type=2 ORDER BY key LIMIT 100`,
          [id, season],
        );
        metrics.push(
          ...boxscore.rows.map((m) => ({
            category: "boxscore",
            key: String(m.key),
            label: String(m.label),
            value: m.value === null ? null : Number(m.value),
            displayValue: m.value === null ? null : String(m.value),
          })),
        );
        const provenance = (
          await client.query(
            `SELECT profile->'sources' AS sources FROM ${STAGE}.games WHERE season=$1 AND ((payload->>'homeTeam')=$2 OR (payload->>'awayTeam')=$2) ORDER BY observed_at DESC,id LIMIT 1`,
            [season, id],
          )
        ).rows[0];
        return {
          team: decode<NflTeam>(row.payload),
          season,
          seasons: records.map((record) => Number(record.season)),
          ...(requested !== undefined && requested !== season
            ? { seasonFallback: { requested, selected: season } }
            : {}),
          seasonHistory: history.rows.map((r) => ({
            season: Number(r.season),
            metrics: recordMetrics(r),
          })),
          historyCoverage: "partial",
          rosterStatsScope: teamScoped ? "team" : "season",
          players: players(p.rows),
          games: g.rows.map((r) => decode<NflGame>(r.payload)),
          metrics,
          coverage: await coverage(client, season),
          sources: provenance
            ? decode<NflSource[]>(provenance.sources)
            : await sources(client, season),
        };
      });
    },
    async getGameProfile(id: string): Promise<GameProfile | null> {
      footballId(id);
      return scoped(async (client) => {
        if (!(await ready(client))) return null;
        let row = (
          await client.query(
            `SELECT profile FROM ${STAGE}.games WHERE id=$1 LIMIT 1`,
            [id],
          )
        ).rows[0];
        if (!row && (await hasAnalyticsTable(client, "game_aliases"))) {
          const aliases = await client.query(
            `SELECT DISTINCT game_id FROM ${ANALYTICS}.game_aliases WHERE alias_id=$1 LIMIT 2`,
            [id],
          );
          if (aliases.rows.length === 1)
            row = (
              await client.query(
                `SELECT profile FROM ${STAGE}.games WHERE id=$1 LIMIT 1`,
                [String(aliases.rows[0].game_id)],
              )
            ).rows[0];
        }
        if (!row) return null;
        const profile = decode<GameProfile>(row.profile);
        if (profile.plays.length > 1000 || profile.playerStats.length > 200)
          throw new NflError("PROJECTION_LIMIT");
        // No internal validation/debug fields cross the server boundary.
        return {
          game: profile.game,
          teams: profile.teams,
          playerStats: profile.playerStats.map((row) => ({
            ...row,
            metrics: relevantMetrics(row.metrics, row.player.position),
          })),
          teamStats: profile.teamStats,
          plays: profile.plays,
          sources: profile.sources,
        };
      });
    },
  };
}
