import { createHash, randomUUID } from "node:crypto";
import {
  atomic,
  createConnection,
  MotherDuckError,
  type ClientFactory,
  type Environment,
  type SqlClient,
} from "../motherduck";
import { NflError, validateNflSeason } from "../nflread";
import type { NflPlayer, NflTeam } from "../nfl-types";
import {
  CORE,
  SITE,
  RIGHTS,
  createEspnClient,
  discoverSeasons,
  eventIndexUrl,
  paginatedRefs,
  SourceUnavailable,
  record,
  espnId,
  type EspnClient,
  type RawDocument,
} from "./espn";
import {
  parseRoster,
  parseSummary,
  parseTeams,
  type ParsedGame,
  type ValidationRecord,
} from "./parse";
import { DDL, RAW, STAGE, ANALYTICS, MODELS, VALIDATE_SQL } from "./sql";
import { collectSeasonStats, type SeasonStats } from "./enrich";
export interface ImportOptions {
  from: number;
  to: number;
  maxGames: number;
  seasonTypes?: number[];
  resume?: boolean;
  inventory?: boolean;
  rosters?: boolean;
  recent?: boolean;
  athleteStats?: boolean;
  deadline?: number;
}
export interface Checkpoint {
  season: number;
  seasonType: number;
  indexHash: string;
  nextOffset: number;
  complete: boolean;
}
export interface ImportBatch {
  runId: string;
  startedAt: string;
  observedAt: string;
  season: number;
  seasonType: number;
  expected: number | null;
  /** Full count-validated event index, never the bounded summary subset. Null means unavailable. */
  indexIds: string[] | null;
  status: "partial" | "complete" | "empty" | "unsupported" | "unavailable";
  documents: RawDocument[];
  games: ParsedGame[];
  teams: NflTeam[];
  roster: NflPlayer[];
  seasonStats?: SeasonStats[];
  validations: ValidationRecord[];
  checkpoint: Checkpoint;
  capabilities: { entityId: string; kind: string; status: string }[];
}
export function validateImportOptions(options: ImportOptions): ImportOptions {
  validateNflSeason(options.from);
  validateNflSeason(options.to);
  if (
    options.from > options.to ||
    !Number.isInteger(options.maxGames) ||
    options.maxGames < 1 ||
    options.maxGames > 50 ||
    (options.seasonTypes &&
      (!options.seasonTypes.length ||
        new Set(options.seasonTypes).size !== options.seasonTypes.length ||
        options.seasonTypes.some((t) => ![1, 2, 3].includes(t))))
  )
    throw new NflError("INVALID_IMPORT", 400);
  return options;
}
export async function collectBatch(
  client: EspnClient,
  season: number,
  seasonType: number,
  maxGames: number,
  previous?: Checkpoint,
  options: {
    rosters?: boolean;
    rosterOffset?: number;
    recent?: boolean;
    now?: () => number;
  } = {},
): Promise<ImportBatch> {
  const now = options.now ?? Date.now,
    startedAt = new Date(now()).toISOString();
  const startDocuments = client.documents.length;
  const batch: ImportBatch = {
    runId: randomUUID(),
    startedAt,
    observedAt: startedAt,
    season,
    seasonType,
    expected: null,
    indexIds: null,
    status: "partial",
    documents: [],
    games: [],
    teams: [],
    roster: [],
    validations: [],
    checkpoint: {
      season,
      seasonType,
      indexHash: "",
      nextOffset: 0,
      complete: false,
    },
    capabilities: [],
  };
  let refs: string[];
  try {
    refs = await paginatedRefs(client, eventIndexUrl(season, seasonType));
  } catch (error) {
    if (!(error instanceof SourceUnavailable) || error.sourceStatus !== 404)
      throw error;
    batch.status = "unsupported";
    batch.checkpoint.complete = true;
    batch.documents = client.documents.slice(startDocuments);
    return batch;
  }
  const ids = refs
    .map((ref) => {
      const match = new URL(ref).pathname.match(/\/events\/(\d{1,12})$/);
      if (!match) throw new NflError("SOURCE_EVENT_REF");
      return match[1];
    })
    .sort();
  // Twenty validated 100-item pages at most; no extra source requests for reconciliation.
  if (ids.length > 2000 || new Set(ids).size !== ids.length)
    throw new NflError("SOURCE_COUNT_MISMATCH");
  batch.indexIds = ids;
  const indexHash = createHash("sha256")
    .update(JSON.stringify(ids))
    .digest("hex");
  let offset =
    previous?.indexHash === indexHash && !previous.complete
      ? previous.nextOffset
      : 0;
  if (!Number.isInteger(offset) || offset < 0 || offset > ids.length)
    throw new NflError("INVALID_CHECKPOINT");
  if (previous && previous.indexHash !== indexHash)
    batch.validations.push({
      code: "INDEX_CHANGED",
      severity: "info",
      entityId: String(season),
      detail: "Restarted bounded scan after upstream index changed",
    });
  batch.expected = ids.length;
  // Team identity is observed from historical summaries; never stamp current logos/names onto history.
  if (season === new Date(now()).getUTCFullYear())
    batch.teams = parseTeams(await client.get(`${SITE}/teams?limit=100`));
  let recentIds: string[] = [];
  if (options.recent && maxGames > 1) {
    const date = (ms: number) =>
      new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");
    const scoreboard = record(
      await client.get(
        `${SITE}/scoreboard?dates=${date(now() - 7 * 86400000)}-${date(now() + 86400000)}&limit=100`,
      ),
    );
    if (!Array.isArray(scoreboard.events) || scoreboard.events.length > 100)
      throw new NflError("SOURCE_SCOREBOARD");
    recentIds = scoreboard.events
      .map(record)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .map((e) => espnId(e.id))
      .filter((id) => ids.includes(id))
      .slice(0, Math.floor(maxGames / 2));
  }
  const scanIds = ids.slice(offset, offset + maxGames - recentIds.length);
  for (const id of [...new Set([...recentIds, ...scanIds])]) {
    try {
      const url = `${SITE}/summary?event=${id}`;
      const game = parseSummary(await client.get(url), season, seasonType, id);
      game.sources = [
        {
          name: "ESPN game summary",
          url,
          retrievedAt: new Date(now()).toISOString(),
          rows: game.playerStats.length,
          license: RIGHTS,
        },
      ];
      batch.games.push(game);
      batch.validations.push(...game.validations);
    } catch (error) {
      if (!(error instanceof SourceUnavailable) || error.sourceStatus !== 404)
        throw error;
      batch.validations.push({
        code: "SUMMARY_UNSUPPORTED",
        severity: "warning",
        entityId: id,
        detail:
          "Indexed ESPN event has no site summary (404); not an empty game",
      });
    }
  }
  offset += scanIds.length;
  batch.checkpoint = {
    season,
    seasonType,
    indexHash,
    nextOffset: offset,
    complete: offset === ids.length,
  };
  batch.status = !ids.length
    ? "empty"
    : offset === ids.length
      ? "complete"
      : "partial";
  // Optional bounded current roster enrichment. Historical absence is recorded, never synthesized.
  if (options.rosters) {
    const teams = batch.teams.length
      ? batch.teams
      : [
          ...new Map(
            batch.games.flatMap((g) => g.teams).map((t) => [t.id, t]),
          ).values(),
        ];
    for (const team of teams.slice(
      options.rosterOffset ?? 0,
      (options.rosterOffset ?? 0) + 4,
    )) {
      let players: NflPlayer[] = [];
      try {
        players = parseRoster(
          await client.get(`${SITE}/teams/${team.id}/roster?season=${season}`),
          season,
          team.id,
        );
      } catch (error) {
        if (!(error instanceof SourceUnavailable) || error.sourceStatus !== 404)
          throw error;
      }
      batch.roster.push(...players);
      batch.capabilities.push({
        entityId: team.id,
        kind: "roster",
        status: players.length ? "available" : "unavailable",
      });
    }
  }
  batch.validations.push({
    code: "INDEX_COMPLETENESS",
    severity: "info",
    entityId: `${season}:${seasonType}`,
    detail: `ESPN index: ${ids.length}; scan offset: ${offset}; summaries imported this batch: ${batch.games.length}. Same provider only.`,
  });
  batch.observedAt = new Date(now()).toISOString();
  batch.documents = client.documents.slice(startDocuments);
  return batch;
}
// PG wire requires a typed scalar subquery before lateral JSON expansion.
// Keep JSON in bind values; direct parameter expansion has ambiguous result types.
const bulk = (client: SqlClient, sql: string, rows: unknown[]) =>
  client.query(sql, [JSON.stringify(rows)]);
/** Writer fencing must happen before any mutation. Caller owns BEGIN/COMMIT. */
export async function publishBatch(
  client: SqlClient,
  batch: ImportBatch,
  expectedEpoch: number,
): Promise<void> {
  const ids = batch.games.map((g) => g.game.id);
  if (
    batch.indexIds !== null &&
    (batch.indexIds.length !== batch.expected ||
      batch.indexIds.length > 2000 ||
      new Set(batch.indexIds).size !== batch.indexIds.length ||
      batch.indexIds.some((id) => !/^\d{1,12}$/.test(id)) ||
      ids.some((id) => !batch.indexIds!.includes(id)))
  )
    throw new NflError("INVALID_INDEX");
  const guard = await client.query(
    `UPDATE ${STAGE}.writer SET epoch=epoch+1 WHERE singleton=1 AND epoch=$1 RETURNING epoch`,
    [expectedEpoch],
  );
  if (guard.rows.length !== 1)
    throw new MotherDuckError(
      "IMPORT_CONFLICT",
      "Another import advanced the checkpoint.",
      409,
    );
  const conflicts = await client.query(
    `SELECT count(*) AS conflicts FROM ${STAGE}.games WHERE id IN (SELECT json_extract_string(value, '$') FROM (SELECT $3::JSON AS document) input, LATERAL json_each(input.document)) AND (season<>$1 OR season_type<>$2)`,
    [batch.season, batch.seasonType, JSON.stringify(ids)],
  );
  if (Number(conflicts.rows[0]?.conflicts) !== 0)
    throw new NflError("SOURCE_EVENT_CONFLICT");
  await bulk(
    client,
    `INSERT INTO ${RAW}.documents SELECT value->>'runId',value->>'url',cast(value->>'retrievedAt' AS TIMESTAMPTZ),value->>'hash',cast(value->>'status' AS INTEGER),value->'payload' FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    batch.documents.map((d) => ({ ...d, runId: batch.runId })),
  );
  for (const [table, key] of [
    ["game_players", "game_id"],
    ["game_teams", "game_id"],
    ["games", "id"],
  ] as const)
    await client.query(
      // Same three bulk deletes for refresh AND shrink, regardless of index size.
      // Null index (404) never authorizes pruning; a validated [] does.
      `DELETE FROM ${STAGE}.${table} WHERE season=$1 AND season_type=$2 AND (${key} IN (SELECT json_extract_string(value, '$') FROM (SELECT $3::JSON AS document) input, LATERAL json_each(input.document)) OR ($4::JSON IS NOT NULL AND ${key} NOT IN (SELECT json_extract_string(value, '$') FROM (SELECT $4::JSON AS document) input, LATERAL json_each(input.document))))`,
      [
        batch.season,
        batch.seasonType,
        JSON.stringify(ids),
        batch.indexIds === null ? null : JSON.stringify(batch.indexIds),
      ],
    );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.games SELECT value->>'id',cast(value->>'season' AS INTEGER),cast(value->>'seasonType' AS INTEGER),cast(value->>'completed' AS BOOLEAN),cast(value->>'boxscore' AS BOOLEAN),cast(value->>'plays' AS BOOLEAN),value->'payload',value->'profile',cast(value->>'observedAt' AS TIMESTAMPTZ) FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    batch.games.map((g) => ({
      id: g.game.id,
      season: batch.season,
      seasonType: batch.seasonType,
      completed: g.completed,
      boxscore: !!g.playerStats.length,
      plays: !!g.plays.length,
      payload: g.game,
      profile: g,
      observedAt: batch.observedAt,
    })),
  );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.game_players SELECT value->>'gameId',cast(value->>'season' AS INTEGER),cast(value->>'seasonType' AS INTEGER),value->>'playerId',value->>'teamId',value->'player',value->'metrics' FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    batch.games.flatMap((g) =>
      g.playerStats.map((p) => ({
        gameId: g.game.id,
        season: batch.season,
        seasonType: batch.seasonType,
        playerId: p.player.id,
        teamId: p.player.team,
        player: p.player,
        metrics: p.metrics,
      })),
    ),
  );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.game_teams SELECT value->>'gameId',cast(value->>'season' AS INTEGER),cast(value->>'seasonType' AS INTEGER),value->>'teamId',value->'metrics' FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    batch.games.flatMap((g) =>
      g.teamStats.map((t) => ({
        ...t,
        gameId: g.game.id,
        season: batch.season,
        seasonType: batch.seasonType,
      })),
    ),
  );
  const teams = [
    ...new Map(
      [...batch.teams, ...batch.games.flatMap((g) => g.teams)].map((t) => [
        t.id,
        t,
      ]),
    ).values(),
  ];
  await client.query(
    `DELETE FROM ${STAGE}.teams WHERE season=$1 AND id IN (SELECT value->>'id' FROM (SELECT $2::JSON AS document) input, LATERAL json_each(input.document))`,
    [batch.season, JSON.stringify(teams)],
  );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.teams SELECT value->>'id',cast(value->>'season' AS INTEGER),value->'payload' FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    teams.map((t) => ({ id: t.id, season: batch.season, payload: t })),
  );
  // Rebuild boxscore identities from the retained game grain; roster identities stay distinct.
  await client.query(
    `DELETE FROM ${STAGE}.players WHERE season=$1 AND origin='boxscore'`,
    [batch.season],
  );
  await client.query(
    `INSERT INTO ${STAGE}.players SELECT p.player_id,p.season,p.team_id,p.payload,'boxscore',cast(g.payload->>'date' AS TIMESTAMPTZ) FROM ${STAGE}.game_players p JOIN ${STAGE}.games g ON g.id=p.game_id WHERE p.season=$1 QUALIFY row_number() OVER (PARTITION BY p.season,p.player_id,p.team_id ORDER BY g.payload->>'date' DESC,p.game_id DESC)=1`,
    [batch.season],
  );
  const rosterTeamIds = batch.capabilities
    .filter((c) => c.kind === "roster" && c.status === "available")
    .map((c) => c.entityId);
  await client.query(
    `DELETE FROM ${STAGE}.players WHERE season=$1 AND origin='roster' AND team_id IN (SELECT json_extract_string(value, '$') FROM (SELECT $2::JSON AS document) input, LATERAL json_each(input.document))`,
    [batch.season, JSON.stringify(rosterTeamIds)],
  );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.players SELECT value->'player'->>'id',cast(value->'player'->>'season' AS INTEGER),value->'player'->>'team',value->'player','roster',cast(value->>'observedAt' AS TIMESTAMPTZ) FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    batch.roster.map((player) => ({ player, observedAt: batch.observedAt })),
  );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.validations SELECT value->>'runId',cast(value->>'season' AS INTEGER),value->>'code',value->>'severity',value->>'entityId',value->>'detail' FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    batch.validations.map((v) => ({
      ...v,
      runId: batch.runId,
      season: batch.season,
    })),
  );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.capabilities SELECT cast(value->>'season' AS INTEGER),value->>'entityId',value->>'kind',value->>'status',cast(value->>'observedAt' AS TIMESTAMPTZ) FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    batch.capabilities.map((c) => ({
      ...c,
      season: batch.season,
      observedAt: batch.observedAt,
    })),
  );
  await client.query(
    `DELETE FROM ${STAGE}.coverage WHERE season=$1 AND season_type=$2`,
    [batch.season, batch.seasonType],
  );
  await client.query(
    `INSERT INTO ${STAGE}.coverage SELECT $1::INTEGER,$2::INTEGER,
    CASE WHEN $3='complete' AND count(*) < $4::INTEGER THEN 'unavailable' ELSE $3 END,$4::INTEGER,count(*)::INTEGER,
    count(*) FILTER (WHERE has_boxscore)::INTEGER,count(*) FILTER (WHERE has_plays)::INTEGER,$5::TIMESTAMPTZ
    FROM ${STAGE}.games WHERE season=$1 AND season_type=$2`,
    [
      batch.season,
      batch.seasonType,
      batch.status,
      batch.expected,
      batch.observedAt,
    ],
  );
  await client.query(
    `DELETE FROM ${STAGE}.checkpoints WHERE season=$1 AND season_type=$2`,
    [batch.season, batch.seasonType],
  );
  await client.query(
    `INSERT INTO ${STAGE}.checkpoints (season,season_type,index_hash,next_offset,complete,updated_at,last_epoch) VALUES ($1,$2,$3,$4,$5,$6::TIMESTAMPTZ,$7)`,
    [
      batch.season,
      batch.seasonType,
      batch.checkpoint.indexHash,
      batch.checkpoint.nextOffset,
      batch.checkpoint.complete,
      batch.observedAt,
      guard.rows[0].epoch,
    ],
  );
  const seasonStats = batch.seasonStats ?? [];
  await client.query(
    `DELETE FROM ${STAGE}.season_player_stats WHERE season=$1 AND season_type=$2 AND player_id IN (SELECT value->>'playerId' FROM (SELECT $3::JSON AS document) input, LATERAL json_each(input.document))`,
    [batch.season, batch.seasonType, JSON.stringify(seasonStats)],
  );
  await bulk(
    client,
    `INSERT INTO ${STAGE}.season_player_stats SELECT cast(value->>'season' AS INTEGER),cast(value->>'seasonType' AS INTEGER),value->>'playerId',value->'metrics',value->>'url',cast(value->>'retrievedAt' AS TIMESTAMPTZ) FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
    seasonStats.map((s) => ({
      ...s,
      season: batch.season,
      seasonType: batch.seasonType,
    })),
  );
  for (const sql of MODELS)
    await client.query(sql, sql.includes("$1") ? [batch.season] : undefined);
  // Same-provider endpoint reconciliation only when every indexed game has a boxscore.
  await client.query(
    `INSERT INTO ${STAGE}.validations
    SELECT $1::VARCHAR,$2::INTEGER,'SEASON_STAT_DISAGREEMENT','warning',s.player_id,
      'ESPN core season versus summed ESPN boxscores: ' || (j.value->>'key')
    FROM ${STAGE}.season_player_stats s,json_each(s.metrics) j,${STAGE}.coverage c,${ANALYTICS}.player_metrics m
    WHERE s.season=$2 AND s.season_type=$3 AND c.season=s.season AND c.season_type=s.season_type
      AND c.status='complete' AND c.games_with_boxscore=c.expected_games
      AND m.season=s.season AND m.season_type=s.season_type AND m.player_id=s.player_id
      AND m.category=(j.value->>'category') AND m.key=(j.value->>'key')
      AND abs(m.value-try_cast(j.value->>'value' AS DOUBLE))>0.001`,
    [batch.runId, batch.season, batch.seasonType],
  );
  const validation = await client.query(VALIDATE_SQL);
  if (Number(validation.rows[0]?.failures) !== 0)
    throw new NflError("PUBLICATION_VALIDATION");
  await client.query(
    `INSERT INTO ${RAW}.runs VALUES ($1,$2::TIMESTAMPTZ,$3::TIMESTAMPTZ,$4,$5)`,
    [
      batch.runId,
      batch.startedAt,
      batch.observedAt,
      batch.documents.length,
      batch.games.length,
    ],
  );
}
export function createFootballImporter(
  options: {
    environment?: Environment;
    clientFactory?: ClientFactory;
    sourceFactory?: (deadline: number) => EspnClient;
  } = {},
) {
  const connection = createConnection(options);
  return async (input: ImportOptions) => {
    const config = validateImportOptions(input);
    const deadline = config.deadline ?? Date.now() + 180_000;
    const source =
      options.sourceFactory?.(deadline - 45_000) ??
      createEspnClient({ deadline: deadline - 45_000 });
    return connection(async (baseClient, database) => {
      // Reserve two 30-second PG timeout windows (in-flight statement + rollback)
      // inside the cron's 210-second budget; no further SQL starts after cutoff.
      const client: SqlClient = {
        ...baseClient,
        async query(sql, values) {
          if (sql !== "ROLLBACK" && Date.now() >= deadline - 60_000)
            throw new NflError("IMPORT_DEADLINE");
          return baseClient.query(sql, values);
        },
      };
      if (database !== "my_db") throw new NflError("INVALID_IMPORT", 400);
      await atomic(client, async () => {
        for (const sql of DDL) await client.query(sql);
      });
      const results: {
        season: number;
        seasonType: number;
        games: number;
        status: string;
        checkpoint: Checkpoint;
      }[] = [];
      if (config.inventory) {
        const seasons = await discoverSeasons(source);
        // Inventory is bounded metadata, not a promise that historical summaries exist.
        await atomic(client, async () => {
          const guard = await client.query(
            `UPDATE ${STAGE}.writer SET epoch=epoch+1 WHERE singleton=1 RETURNING epoch`,
          );
          if (guard.rows.length !== 1) throw new NflError("IMPORT_CONFLICT");
          const runId = randomUUID();
          await bulk(
            client,
            `INSERT INTO ${RAW}.documents SELECT value->>'runId',value->>'url',cast(value->>'retrievedAt' AS TIMESTAMPTZ),value->>'hash',cast(value->>'status' AS INTEGER),value->'payload' FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
            source.documents.map((d) => ({ ...d, runId })),
          );
          await bulk(
            client,
            `INSERT INTO ${STAGE}.capabilities SELECT cast(value->>'season' AS INTEGER),'nfl','season-index','indexed',current_timestamp FROM (SELECT $1::JSON AS document) input, LATERAL json_each(input.document)`,
            seasons.map((season) => ({ season })),
          );
        });
      }
      let remaining = config.maxGames;
      for (let season = config.from; season <= config.to; season++) {
        if (remaining <= 0 || Date.now() + 60_000 >= deadline) return results;
        const types = [...(config.seasonTypes ?? [2, 3, 1])];
        if (config.resume) {
          // One bounded metadata read per season, not per game. Unvisited types
          // run first, then least-recently-published types. Rotate partial scans
          // too: a growing REG index must not monopolize correction batches.
          // Durable epochs break clock ties and survive process restarts.
          const schedule = (
            await client.query(
              `SELECT season_type,complete,last_epoch FROM ${STAGE}.checkpoints WHERE season=$1 LIMIT 4`,
              [season],
            )
          ).rows;
          if (
            schedule.length > 3 ||
            new Set(schedule.map((r) => Number(r.season_type))).size !==
              schedule.length
          )
            throw new NflError("INVALID_CHECKPOINT");
          types.sort((a, b) => {
            const left = schedule.find((r) => Number(r.season_type) === a);
            const right = schedule.find((r) => Number(r.season_type) === b);
            const l = BigInt(String(left?.last_epoch ?? 0));
            const r = BigInt(String(right?.last_epoch ?? 0));
            return l < r ? -1 : l > r ? 1 : 0;
          });
        }
        for (const seasonType of types) {
          if (remaining <= 0 || Date.now() + 60_000 >= deadline) return results;
          const state = await client.query(
            `SELECT epoch FROM ${STAGE}.writer WHERE singleton=1`,
          );
          if (state.rows.length !== 1) throw new NflError("IMPORT_CONFLICT");
          const row = (
            await client.query(
              `SELECT * FROM ${STAGE}.checkpoints WHERE season=$1 AND season_type=$2`,
              [season, seasonType],
            )
          ).rows[0];
          const previous: Checkpoint | undefined = row
            ? {
                season,
                seasonType,
                indexHash: String(row.index_hash),
                nextOffset: Number(row.next_offset),
                complete: row.complete === true,
              }
            : undefined;
          // Completed historical scans are skipped on resume. Current/prior seasons cycle for corrections.
          if (
            config.resume &&
            previous?.complete &&
            season < new Date().getUTCFullYear() - 1
          )
            continue;
          const rosterCount = (
            await client.query(
              `SELECT count(*) AS count FROM ${STAGE}.capabilities WHERE season=$1 AND kind='roster'`,
              [season],
            )
          ).rows[0];
          const batch = await collectBatch(
            source,
            season,
            seasonType,
            remaining,
            config.resume ? previous : undefined,
            {
              rosters: config.rosters,
              rosterOffset: Number(rosterCount?.count ?? 0) % 32,
              recent: config.recent,
            },
          );
          if (config.athleteStats) {
            const candidates = (
              await client.query(
                `SELECT p.id FROM ${STAGE}.players p LEFT JOIN ${STAGE}.season_player_stats s ON s.player_id=p.id AND s.season=p.season AND s.season_type=$2 WHERE p.season=$1 GROUP BY p.id ORDER BY max(s.observed_at) ASC NULLS FIRST,p.id LIMIT 2`,
                [season, seasonType],
              )
            ).rows.map((r) => String(r.id));
            const start = source.documents.length;
            batch.seasonStats = await collectSeasonStats(
              source,
              season,
              seasonType,
              candidates.length
                ? candidates
                : batch.games.flatMap((g) =>
                    g.playerStats.map((p) => p.player.id),
                  ),
            );
            batch.documents.push(...source.documents.slice(start));
            batch.capabilities.push(
              ...batch.seasonStats.map((s) => ({
                entityId: s.playerId,
                kind: "athlete-season-stats",
                status: s.metrics.length ? "available" : "unavailable",
              })),
            );
          }
          if (Date.now() + 30_000 >= deadline)
            throw new NflError("IMPORT_DEADLINE");
          await atomic(client, () =>
            publishBatch(client, batch, Number(state.rows[0].epoch)),
          );
          remaining -= Math.max(
            1,
            batch.documents.filter((d) =>
              new URL(d.url).pathname.endsWith("/summary"),
            ).length,
          );
          const coverage = (
            await client.query(
              `SELECT status FROM ${STAGE}.coverage WHERE season=$1 AND season_type=$2`,
              [season, seasonType],
            )
          ).rows[0];
          results.push({
            season,
            seasonType,
            games: batch.games.length,
            status: String(coverage?.status ?? batch.status),
            checkpoint: batch.checkpoint,
          });
        }
      }
      return results;
    });
  };
}
export const FOOTBALL_SOURCE_REFERENCE = CORE;
