"use node";
import { createHash } from "node:crypto";
import { parquetMetadata, parquetReadObjects, parquetSchema } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import type { SeasonInput, SourceRow } from "./model";

const BASE = "https://github.com/nflverse/nflverse-data/releases/download/";
const FILE_BYTES = 80 * 1024 * 1024;
const DECODED_BYTES = 96 * 1024 * 1024;
const MAX_ROWS = 120_000;
const bio = [
  "gsis_id",
  "gsis_it_id",
  "esb_id",
  "espn_id",
  "pfr_id",
  "full_name",
  "birth_date",
  "display_name",
  "player_name",
  "player_display_name",
  "position",
  "team",
  "latest_team",
  "last_season",
  "jersey_number",
  "height",
  "weight",
  "college",
  "college_name",
  "headshot_url",
  "headshot",
  "status",
  "season",
  "week",
];
const metrics = [
  "completions",
  "attempts",
  "passing_yards",
  "passing_tds",
  "passing_interceptions",
  "interceptions",
  "sacks_suffered",
  "sacks",
  "sack_yards_lost",
  "sack_yards",
  "carries",
  "rushing_yards",
  "rushing_tds",
  "receptions",
  "targets",
  "receiving_yards",
  "receiving_tds",
  "fumbles_total",
  "fumbles_lost_total",
  "def_tackles_solo",
  "def_tackles_for_loss",
  "def_sacks",
  "def_qb_hits",
  "def_interceptions",
  "def_interception_yards",
  "def_pass_defended",
  "def_tds",
  "fg_made",
  "fg_att",
  "pat_made",
  "pat_att",
  "pt_att",
  "pt_yards",
  "pt_inside_20",
  "kickoff_returns",
  "kickoff_return_yards",
  "punt_returns",
  "punt_return_yards",
  "fantasy_points",
];
type Dataset =
  | "teams"
  | "players"
  | "rosters"
  | "schedules"
  | "playerStats"
  | "teamStats"
  | "plays";
interface Asset {
  dataset: Dataset;
  path: string;
  columns: string[];
  required: string[];
}
/** Same canonical paths and WEEK grain as nflreadpy; no alternate summary releases. */
export function seasonAssets(season: number): Asset[] {
  if (!Number.isInteger(season) || season < 1920 || season > new Date().getUTCFullYear())
    throw new Error("INVALID_SEASON");
  const weekly = [
    "season",
    "season_type",
    "week",
    "game_id",
    "team",
    "recent_team",
    "opponent_team",
    "opponent",
    ...metrics,
  ];
  return [
    {
      dataset: "teams",
      path: "teams/teams_colors_logos",
      required: ["team_abbr", "team_name"],
      columns: [
        "team_abbr",
        "team_name",
        "team_conf",
        "team_division",
        "team_logo_espn",
        "team_color",
        "team_color2",
      ],
    },
    {
      dataset: "players",
      path: "players/players",
      required: ["gsis_id"],
      columns: bio,
    },
    {
      dataset: "rosters",
      path: `rosters/roster_${season}`,
      required: ["season", "team"],
      columns: bio,
    },
    {
      dataset: "schedules",
      path: "schedules/games",
      required: ["season", "game_id", "game_type", "week", "home_team", "away_team", "gameday"],
      columns: [
        "season",
        "game_id",
        "game_type",
        "week",
        "home_team",
        "away_team",
        "gameday",
        "gametime",
        "home_score",
        "away_score",
        "espn",
      ],
    },
    ...(season >= 1999
      ? [
          {
            dataset: "playerStats" as const,
            path: `stats_player/stats_player_week_${season}`,
            required: ["season", "season_type", "week", "player_id"],
            columns: [...new Set([...weekly, ...bio, "player_id"])],
          },
          {
            dataset: "teamStats" as const,
            path: `stats_team/stats_team_week_${season}`,
            required: ["season", "season_type", "week", "team"],
            columns: weekly,
          },
          {
            dataset: "plays" as const,
            path: `pbp/play_by_play_${season}`,
            required: ["season", "game_id", "play_id", "desc"],
            columns: [
              "season",
              "season_type",
              "game_id",
              "play_id",
              "play_deleted",
              "desc",
              "qtr",
              "time",
              "touchdown",
              "safety",
              "defensive_two_point_conv",
              "defensive_extra_point_conv",
              "field_goal_result",
              "extra_point_result",
              "two_point_conv_result",
            ],
          },
        ]
      : []),
  ];
}
function allowed(url: string, redirect: boolean) {
  const u = new URL(url);
  if (
    u.protocol !== "https:" ||
    u.username ||
    u.password ||
    u.port ||
    u.hash ||
    !(
      (u.href.startsWith(BASE) && !u.search) ||
      (redirect && u.hostname === "release-assets.githubusercontent.com")
    )
  )
    throw new Error("UNEXPECTED_SOURCE_URL");
}
/** Bounded credential-free download. Redirects may only reach GitHub's release CDN. */
export async function download(url: string, fetcher: typeof fetch = fetch): Promise<ArrayBuffer> {
  allowed(url, false);
  const signal = AbortSignal.timeout(90_000);
  let response: Response | undefined;
  for (let redirects = 0; redirects <= 3; redirects++) {
    response = await fetcher(url, {
      redirect: "manual",
      credentials: "omit",
      signal,
    });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    await response.body?.cancel();
    if (!location || redirects === 3) throw new Error("SOURCE_REDIRECT_LIMIT");
    url = new URL(location, url).href;
    allowed(url, true);
  }
  if (!response?.ok || !response.body) {
    await response?.body?.cancel();
    throw new Error(`SOURCE_HTTP_${response?.status ?? 0}`);
  }
  const length = Number(response.headers.get("content-length"));
  if (!Number.isSafeInteger(length) || length < 0 || length > FILE_BYTES) {
    await response.body.cancel();
    throw new Error("SOURCE_TOO_LARGE");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((bytes += value.byteLength) > FILE_BYTES) throw new Error("SOURCE_TOO_LARGE");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
  }
  if (length && bytes !== length) throw new Error("TRUNCATED_SOURCE");
  const file = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) {
    file.set(chunk, offset);
    offset += chunk.length;
  }
  return file.buffer;
}
function sourceValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "string" || typeof value === "bigint") return String(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "1" : "0";
  throw new Error("UNEXPECTED_SOURCE_VALUE");
}
export async function decodeAsset(
  file: ArrayBuffer,
  asset: Asset,
  season: number,
): Promise<SourceRow[]> {
  if (file.byteLength < 12 || file.byteLength > FILE_BYTES) throw new Error("INVALID_SOURCE_SIZE");
  const footerBytes = new DataView(file).getUint32(file.byteLength - 8, true);
  if (footerBytes > 4 * 1024 * 1024) throw new Error("SOURCE_METADATA_TOO_LARGE");
  const metadata = parquetMetadata(file);
  if (
    metadata.num_rows < 0n ||
    metadata.num_rows > BigInt(MAX_ROWS) ||
    metadata.schema.length > 1024
  )
    throw new Error("SOURCE_ROW_LIMIT");
  const names = new Set(parquetSchema(metadata).children.map((c) => c.element.name));
  if (asset.required.some((c) => !names.has(c)))
    throw new Error(`SOURCE_SCHEMA_CHANGED:${asset.dataset}`);
  const columns = asset.columns.filter((c) => names.has(c));
  let expanded = 0;
  for (const group of metadata.row_groups) {
    for (const column of group.columns) {
      const m = column.meta_data;
      if (m && columns.includes(m.path_in_schema[0])) expanded += Number(m.total_uncompressed_size);
    }
  }
  if (!Number.isSafeInteger(expanded) || expanded < 0 || expanded > DECODED_BYTES)
    throw new Error("SOURCE_EXPANSION_LIMIT");
  const decoded: Record<string, unknown>[] = await parquetReadObjects({
    file,
    metadata,
    columns,
    compressors,
  });
  if (decoded.length !== Number(metadata.num_rows)) throw new Error("SOURCE_COUNT_MISMATCH");
  const rows: SourceRow[] = [];
  const occurrences = new Map<string, number>();
  let bytes = 0;
  for (const row of decoded) {
    const native = Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, sourceValue(value)]),
    );
    if (native.season && Number(native.season) !== season) {
      if (asset.dataset === "schedules") continue;
      throw new Error(`SOURCE_SEASON_MISMATCH:${asset.dataset}`);
    }
    if (
      asset.dataset === "rosters" &&
      ["gsis_id", "gsis_it_id", "esb_id", "espn_id", "pfr_id"].every(
        (key) => !native[key]?.trim() || /^(?:NA|N\/A|NULL|NaN|\\N)$/i.test(native[key].trim()),
      )
    ) {
      // Identify this source observation, not a person inferred from a name.
      // Full row + duplicate occurrence keeps same-name people separate; the
      // season-specific asset path deliberately prevents cross-year linking.
      const record = JSON.stringify(Object.entries(native).sort(([a], [b]) => a.localeCompare(b)));
      const occurrence = occurrences.get(record) ?? 0;
      occurrences.set(record, occurrence + 1);
      native.source_record_id =
        "roster-" +
        createHash("sha256")
          .update(JSON.stringify([asset.path, record, occurrence]))
          .digest("hex")
          .slice(0, 20);
    }
    if ((bytes += Buffer.byteLength(JSON.stringify(native))) > DECODED_BYTES)
      throw new Error("SOURCE_EXPANSION_LIMIT");
    rows.push(native);
  }
  if (["teams", "players", "rosters"].includes(asset.dataset) && !rows.length)
    throw new Error(`EMPTY_SOURCE:${asset.dataset}`);
  return rows;
}
/** Source bytes exist only in action memory; only typed domain records are persisted. */
export async function fetchSeason(
  season: number,
  fetcher: typeof fetch = fetch,
): Promise<SeasonInput> {
  const assets = seasonAssets(season);
  const input: SeasonInput = {
    season,
    retrievedAt: new Date().toISOString(),
    teams: [],
    players: [],
    rosters: [],
    schedules: [],
    playerStats: [],
    teamStats: [],
    plays: [],
    sources: [],
  };
  // Sequential decoding bounds peak memory, especially for wide play-by-play files.
  for (const asset of assets) {
    const url = `${BASE}${asset.path}.parquet`;
    const rows = await decodeAsset(await download(url, fetcher), asset, season);
    input[asset.dataset] = rows;
    input.sources.push({
      name: `NFLverse · ${asset.dataset}`,
      url,
      retrievedAt: input.retrievedAt,
      rows: rows.length,
      license: "CC-BY-4.0",
    });
  }
  return input;
}
