/** Node-only public-source adapters. Existing Python-produced Parquet caches remain readable. */
import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { join, basename, extname } from "node:path";
import { randomUUID } from "node:crypto";
import { load } from "cheerio";
import { parse } from "csv-parse/sync";
import { asyncBufferFromFile, parquetReadObjects } from "hyparquet";
import { compressors } from "hyparquet-compressors";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { SKILL_POSITIONS, nameKey, teamKey, isSkillPosition } from "./model";
import type {
  Coaches,
  News,
  Projection,
  RankingPlayer,
  Rankings,
  Row,
  SkillPosition,
} from "./model";
export { SKILL_POSITIONS, nameKey, teamKey } from "./model";
export const HTTP_TIMEOUT = 45_000;
export const DOWNLOAD_WORKERS = 4;
const FP_ROOT = "https://www.fantasypros.com/nfl";
const NFL_DATA = "https://github.com/nflverse/nflverse-data/releases/download";
export interface SourceEntry {
  url: string;
  retrieved_at: string;
  file: string;
  status: "ok" | "unavailable";
  error?: string;
  rows?: number;
  seasons?: (string | number)[];
  published_at?: string;
  usable_rows?: number;
}
export type Manifest = Record<string, SourceEntry>;
export interface SourceJob {
  key: string;
  url: string;
  extension: "txt" | "pdf" | "parquet" | "csv";
}
export type Download = (url: string) => Promise<Uint8Array>;
export async function download(url: string): Promise<Uint8Array> {
  const response = await fetch(url, {
    headers: { "User-Agent": "ambiance-fantasy-research/0.1" },
    signal: AbortSignal.timeout(HTTP_TIMEOUT),
    cache: "no-store",
  });
  if (!response.ok)
    throw new Error(`HTTP ${response.status} ${response.statusText}: ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}
export async function atomicWrite(
  path: string,
  contents: string | Uint8Array,
): Promise<void> {
  const temp = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, contents);
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}
export function sourceJobs(season: number): SourceJob[] {
  const jobs: SourceJob[] = [
    {
      key: "fp_rank",
      url: `${FP_ROOT}/rankings/ppr-cheatsheets.php`,
      extension: "txt",
    },
    { key: "fp_adp", url: `${FP_ROOT}/adp/ppr-overall.php`, extension: "txt" },
    {
      key: "sleeper_players",
      url: "https://api.sleeper.app/v1/players/nfl",
      extension: "txt",
    },
    {
      key: "sleeper",
      url: "https://api.sleeper.app/v1/state/nfl",
      extension: "txt",
    },
    {
      key: "ids",
      url: "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_playerids.csv",
      extension: "csv",
    },
    {
      key: "rankings",
      url: "https://raw.githubusercontent.com/dynastyprocess/data/master/files/db_fpecr_latest.csv",
      extension: "csv",
    },
  ];
  for (const year of [season, season - 1])
    jobs.push({
      key: `clay_${year}`,
      url: `https://g.espncdn.com/s/ffldraftkit/${String(year).slice(-2)}/NFLDK${year}_CS_ClayProjections${year}.pdf`,
      extension: "pdf",
    });
  for (const position of SKILL_POSITIONS)
    jobs.push({
      key: `fp_${position.toLowerCase()}`,
      url: `${FP_ROOT}/projections/${position.toLowerCase()}.php?week=draft&scoring=PPR`,
      extension: "txt",
    });
  for (let year = season - 3; year < season; year++)
    jobs.push({
      key: `stats_${year}`,
      url: `${NFL_DATA}/stats_player/stats_player_week_${year}.parquet`,
      extension: "parquet",
    });
  for (const year of [season - 2, season - 1])
    jobs.push({
      key: `injuries_${year}`,
      url: `${NFL_DATA}/injuries/injuries_${year}.parquet`,
      extension: "parquet",
    });
  jobs.push({
    key: `rosters_${season}`,
    url: `${NFL_DATA}/rosters/roster_${season}.parquet`,
    extension: "parquet",
  });
  jobs.push({
    key: `opportunity_${season - 1}`,
    url: `https://github.com/ffverse/ffopportunity/releases/download/latest-data/ep_weekly_${season - 1}.parquet`,
    extension: "parquet",
  });
  return jobs;
}
async function pooledMap<T, R>(
  items: T[],
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const output = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(DOWNLOAD_WORKERS, items.length) },
      async () => {
        while (next < items.length) {
          const index = next++;
          output[index] = await task(items[index]);
        }
      },
    ),
  );
  return output;
}
export function sourcePath(
  root: string,
  manifest: Manifest,
  key: string,
): string {
  const entry = manifest[key];
  if (!entry || !entry.file || basename(entry.file) !== entry.file)
    throw new Error(`Invalid saved source path: ${key}`);
  return join(root, entry.file);
}
export async function readRows(
  path: string,
  extension = extname(path),
): Promise<Row[]> {
  if (extension === ".csv") {
    const rows: Row[] = parse(await readFile(path, "utf8"), {
      columns: true,
      bom: true,
      skip_empty_lines: true,
    });
    // Retain IDs as strings (including leading zeroes), matching the join semantics.
    return rows.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => [
          key,
          value === "" || value === "NA" ? null : value,
        ]),
      ),
    );
  }
  if (extension === ".json")
    return JSON.parse(await readFile(path, "utf8")) as Row[];
  if (extension !== ".parquet")
    throw new Error(`Unsupported source table format: ${extension}`);
  const rows: Row[] = await parquetReadObjects({
    file: await asyncBufferFromFile(path),
    compressors,
  });
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        typeof value === "bigint" ? Number(value) : value,
      ]),
    ),
  );
}
export async function fetchSources(
  root: string,
  season: number,
  offline: boolean,
  options: {
    download?: Download;
    jobs?: SourceJob[];
    log?: (message: string) => void;
  } = {},
): Promise<Manifest> {
  await mkdir(root, { recursive: true });
  const manifestPath = join(root, "manifest.json");
  if (offline) {
    try {
      return JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT")
        throw new Error(
          "No saved source manifest. Run without --offline first.",
        );
      throw error;
    }
  }
  const entries = await pooledMap(
    options.jobs ?? sourceJobs(season),
    async (job) => {
      const entry: SourceEntry = {
        url: job.url,
        retrieved_at: new Date().toISOString(),
        file: `${job.key}.${job.extension}`,
        status: "unavailable",
      };
      const path = join(root, entry.file),
        temp = `${path}.${randomUUID()}.tmp`;
      try {
        await writeFile(temp, await (options.download ?? download)(job.url));
        if (job.extension === "parquet" || job.extension === "csv") {
          const rows = await readRows(temp, `.${job.extension}`);
          entry.rows = rows.length;
          entry.seasons = [
            ...new Set(
              rows.flatMap((row) =>
                row.season == null ? [] : [row.season as string | number],
              ),
            ),
          ];
        }
        await rename(temp, path);
        entry.status = "ok";
      } catch (error) {
        entry.error =
          error instanceof Error
            ? `${error.name}: ${error.message}`
            : String(error);
      } finally {
        await rm(temp, { force: true });
      }
      (options.log ?? console.log)(`${job.key}: ${entry.status}`);
      return [job.key, entry] as const;
    },
  );
  const manifest = Object.fromEntries(entries);
  // Never copy a previous success into a failed refresh's manifest.
  await atomicWrite(manifestPath, JSON.stringify(manifest, null, 2));
  return manifest;
}
export async function readFrame(
  root: string,
  manifest: Manifest,
  key: string,
): Promise<Row[]> {
  return manifest[key]?.status === "ok"
    ? readRows(sourcePath(root, manifest, key))
    : [];
}
/** Extract JSON from a script assignment without ever evaluating source JavaScript. */
export function scriptJson(text: string, variable: string): unknown {
  const $ = load(text),
    escaped = variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  for (const script of $("script").toArray()) {
    const content = $(script).text(),
      match = new RegExp(`\\b${escaped}\\s*=\\s*`).exec(content);
    if (!match) continue;
    const start = match.index + match[0].length;
    let depth = 0,
      quoted = false,
      escapedChar = false;
    for (let i = start; i < content.length; i++) {
      const char = content[i];
      if (quoted) {
        if (escapedChar) escapedChar = false;
        else if (char === "\\") escapedChar = true;
        else if (char === '"') quoted = false;
      } else if (char === '"') quoted = true;
      else if (char === "{" || char === "[") depth++;
      else if (char === "}" || char === "]") {
        if (--depth === 0)
          return JSON.parse(content.slice(start, i + 1)) as unknown;
      }
    }
    throw new Error(`Invalid JSON in ${variable}`);
  }
  throw new Error(`Public page no longer contains ${variable}`);
}
export async function readRankings(
  path: string,
  season: number,
): Promise<[Rankings, Record<string, number>]> {
  const text = await readFile(path, "utf8"),
    data = scriptJson(text, "ecrData") as Rankings;
  if (
    Number(data.year) !== season ||
    data.scoring !== "PPR" ||
    Number(data.week) !== 0
  )
    throw new Error("Ranking season, scoring, or draft period does not match.");
  if (!Array.isArray(data.players) || data.players.length < 200)
    throw new Error("Ranking source returned an incomplete draft pool.");
  if (
    data.players.some(
      (p) => !p.player_name || !Number.isFinite(Number(p.rank_ecr)),
    )
  )
    throw new Error("Ranking source contains invalid players.");
  const market = scriptJson(text, "adpData") as {
    player_id: number | string;
    rank_ecr: number;
  }[];
  return [
    data,
    Object.fromEntries(
      market.map((p) => [String(p.player_id), Number(p.rank_ecr)]),
    ),
  ];
}
export async function readAdp(path: string): Promise<Record<string, number>> {
  const config = scriptJson(
    await readFile(path, "utf8"),
    "window.FP.reportConfig",
  ) as { table: { rows: { id: string | number; avg?: number | null }[] } };
  if (!Array.isArray(config?.table?.rows))
    throw new Error("ADP table rows unavailable.");
  return Object.fromEntries(
    config.table.rows
      .filter((p) => p.avg != null)
      .map((p) => [String(p.id), Number(p.avg)]),
  );
}
export async function readFpPoints(
  path: string,
): Promise<Record<string, number>> {
  const $ = load(await readFile(path, "utf8")),
    output: Record<string, number> = {};
  for (const row of $("#data tr").toArray()) {
    const cells = $(row).find("td"),
      link = cells.first().find("a").first();
    if (!cells.length || !link.length) continue;
    const text = cells.last().text().replace(/,/g, "").trim(),
      value = Number(text);
    if (text && Number.isFinite(value))
      output[nameKey(link.text().trim())] = value;
  }
  return output;
}
interface PdfText {
  str: string;
  x: number;
  y: number;
  width: number;
}
function pdfLines(items: PdfText[], layout: boolean): string[] {
  const lines: { y: number; items: PdfText[] }[] = [];
  for (const item of [...items].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const line = lines.at(-1);
    if (line && Math.abs(line.y - item.y) < 0.75) line.items.push(item);
    else lines.push({ y: item.y, items: [item] });
  }
  return lines.map((line) => {
    const sorted = line.items.sort((a, b) => a.x - b.x);
    return sorted
      .map((item, index) => {
        const previous = sorted[index - 1],
          gap = previous ? item.x - previous.x - previous.width : 0;
        return (
          (index ? (layout && gap > 6 ? "  " : " ") : "") + item.str.trim()
        );
      })
      .join("");
  });
}
export async function readClay(
  path: string,
  season: number,
): Promise<[Record<string, Projection>, Record<string, Coaches>, string]> {
  const task = getDocument({
    data: new Uint8Array(await readFile(path)),
    useSystemFonts: true,
    verbosity: 0,
  });
  try {
    const document = await task.promise;
    const players: Record<string, Projection> = {};
    let coaches: Record<string, Coaches> = {},
      date = "";
    for (let index = 1; index <= document.numPages; index++) {
      const page = await document.getPage(index),
        content = await page.getTextContent();
      const items: PdfText[] = content.items.flatMap((item) =>
        "str" in item && item.str.trim()
          ? [
              {
                str: item.str,
                x: item.transform[4],
                y: item.transform[5],
                width: item.width,
              },
            ]
          : [],
      );
      const lines = pdfLines(items, false),
        text = lines.join("\n");
      if (index === 1) {
        if (!text.includes(`${season} NFL Projection`))
          throw new Error("ESPN guide season does not match.");
        const match = /Updated:\s*(\d+)\/(\d+)\/(\d+)/.exec(text);
        if (!match) throw new Error("ESPN guide has no publication date.");
        date = isoDate(Number(match[3]), Number(match[1]), Number(match[2]));
      }
      if (
        text.includes("Current Coaching Staffs") &&
        text.includes("Offensive Coordinator")
      ) {
        const found: Record<string, Coaches> = {};
        for (const line of pdfLines(items, true)) {
          const cells = line.trim().split(/\s{2,}/);
          if (cells.length === 6 && /^[A-Z]{2,3}$/.test(cells[0]))
            found[teamKey(cells[0])] = {
              head_coach: cells[1],
              coordinator: cells[2],
              playcaller: cells[3],
            };
        }
        if (Object.keys(found).length === 32) coaches = found;
      }
      const headers: [string, SkillPosition][] = [
        ["Quarterback Team", "QB"],
        ["Running Back Team", "RB"],
        ["Wide Receiver Team", "WR"],
        ["Tight End Team", "TE"],
      ];
      // PDF.js spatial order includes the page title before the table header.
      const position = headers.find(([header]) =>
        lines.slice(0, 3).some((line) => line.startsWith(header)),
      )?.[1];
      if (!position) continue;
      for (const line of lines.slice(1)) {
        const match =
          /^(.+?)\s+([A-Z]{2,3})\s+(\d+)\s+(-?\d+)\s+(\d+)\s+(.+)/.exec(line);
        if (!match) continue;
        const [, name, team, , points, games, rest] = match,
          numbers = rest.replace(/%/g, "").trim().split(/\s+/).map(Number);
        if (numbers.length !== 9 || numbers.some((n) => !Number.isFinite(n)))
          continue;
        let targets = 0,
          receptions = 0,
          recYards = 0,
          recTd = 0,
          carries = 0,
          rushYards = 0,
          rushTd = 0,
          passYards = 0,
          passTd = 0,
          interceptions = 0;
        if (position === "QB")
          [, , passYards, passTd, interceptions, , carries, rushYards, rushTd] =
            numbers;
        else
          [carries, rushYards, rushTd, targets, receptions, recYards, recTd] =
            numbers;
        players[nameKey(name)] = {
          name,
          team: teamKey(team),
          pos: position,
          points: Number(points),
          games: Number(games),
          targets,
          receptions,
          rec_yards: recYards,
          rec_td: recTd,
          carries,
          rush_yards: rushYards,
          rush_td: rushTd,
          pass_yards: passYards,
          pass_td: passTd,
          interceptions,
        };
      }
      page.cleanup();
    }
    if (Object.keys(players).length < 250)
      throw new Error(
        `ESPN projection parser returned fewer than 250 players (${Object.keys(players).length}).`,
      );
    if (Object.keys(coaches).length !== 32)
      throw new Error(
        "Could not identify all 32 coaching staffs in ESPN guide.",
      );
    return [players, coaches, date];
  } finally {
    await task.destroy();
  }
}
export function isoDate(year: number, month: number, day: number): string {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    throw new Error("Invalid source publication date.");
  return date.toISOString().slice(0, 10);
}
export async function fetchNews(
  root: string,
  players: RankingPlayer[],
  limit: number,
  offline: boolean,
  fetcher: Download = download,
): Promise<Record<string, News>> {
  const path = join(root, "news.json");
  if (offline) {
    try {
      return JSON.parse(await readFile(path, "utf8")) as Record<string, News>;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
      throw error;
    }
  }
  const pool = players
    .filter((player) => isSkillPosition(player.player_position_id))
    .slice(0, Math.max(0, limit));
  const entries = await pooledMap(pool, async (player) => {
    const url = `${FP_ROOT}/news/${player.player_filename}`,
      result: News = {
        url,
        retrieved_at: new Date().toISOString(),
        status: "no headline found",
      };
    try {
      const $ = load(Buffer.from(await fetcher(url)).toString("utf8"));
      const link = $("a[href]")
        .filter((_, element) =>
          /\/nfl\/news\/\d+\//.test($(element).attr("href") ?? ""),
        )
        .first();
      if (link.length) {
        const timestamp = link
          .closest("div.subsection")
          .find(".timestamp")
          .first();
        Object.assign(result, {
          status: "ok",
          headline: link.text().trim().split(/\s+/).slice(0, 25).join(" "),
          article_url: new URL(
            link.attr("href")!,
            "https://www.fantasypros.com",
          ).href,
          reported_age: timestamp.length
            ? timestamp.text().trim()
            : "date unavailable",
        });
      }
    } catch (error) {
      result.status = "unavailable";
      result.error = error instanceof Error ? error.message : String(error);
    }
    return [String(player.player_id), result] as const;
  });
  const output = Object.fromEntries(entries);
  await mkdir(root, { recursive: true });
  await atomicWrite(path, JSON.stringify(output, null, 2));
  console.log(
    `News: ${Object.values(output).filter((news) => news.status === "ok").length}/${entries.length} headlines`,
  );
  return output;
}
