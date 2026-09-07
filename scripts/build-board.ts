#!/usr/bin/env -S npx tsx
/** Build dated ingestion artifacts for the app. Does not connect to or deploy Convex. */
import { mkdir, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  League,
  assemblePlayers,
  historicalStats,
  injuryHistory,
  opportunityStats,
  rankPlayers,
  isSkillPosition,
} from "../src/lib/model";
import type {
  Baselines,
  Coaches,
  DraftContext,
  EditorialNote,
  Player,
  Ranked,
  Row,
} from "../src/lib/model";
import {
  atomicWrite,
  fetchSources,
  fetchNews,
  readRankings,
  readClay,
  readAdp,
  readFpPoints,
  readFrame,
  sourcePath,
  isoDate,
} from "../src/lib/sources";
import type { Manifest } from "../src/lib/sources";
export const MODEL_VERSION = "ppr-redraft-1";
export const DEFAULT_NEWS_LIMIT = 180;
export interface Board {
  season: number;
  built_at: string;
  ranking_date: string;
  projection_date: string;
  editorial_date: string | null;
  offline: boolean;
  model: string;
  league: ReturnType<League["toDict"]>;
  players: Ranked<Player>[];
  teams: Record<string, Coaches>;
  prior_teams: Record<string, Coaches>;
  team_notes: Record<string, EditorialNote>;
  baselines: Baselines;
  sources: Manifest;
  warnings: string[];
  coverage: {
    players: number;
    teams: number;
    projections: number;
    history: number;
    injury_history: number;
    headlines: number;
    adp: number;
    market_order: number;
  };
}
export interface BuildOptions {
  rawRoot?: string;
  contextPath?: string;
}
export async function buildBoard(
  root: string,
  season: number,
  league = new League(),
  offline = false,
  newsLimit = DEFAULT_NEWS_LIMIT,
  options: BuildOptions = {},
): Promise<Board> {
  league.validate();
  if (!Number.isInteger(season) || season < 1900 || season > 9999)
    throw new Error("Invalid draft season.");
  if (!Number.isInteger(newsLimit) || newsLimit < 0)
    throw new Error("News limit must be a nonnegative integer.");
  const raw = options.rawRoot ?? join(root, "raw"),
    manifest = await fetchSources(raw, season, offline);
  const required = [
    "fp_rank",
    `clay_${season}`,
    "ids",
    "sleeper_players",
    "sleeper",
    `stats_${season - 1}`,
  ];
  const failures = required.filter((key) => manifest[key]?.status !== "ok");
  if (failures.length)
    throw new Error(`Required sources unavailable: ${failures.join(", ")}`);
  const state = JSON.parse(
    await readFile(sourcePath(raw, manifest, "sleeper"), "utf8"),
  ) as { season: string | number };
  if (Number(state.season) !== season)
    throw new Error(
      "Sleeper's current season differs from the requested draft season.",
    );
  const [rankings, market] = await readRankings(
    sourcePath(raw, manifest, "fp_rank"),
    season,
  );
  const [projections, coaches, clayDate] = await readClay(
    sourcePath(raw, manifest, `clay_${season}`),
    season,
  );
  let priorCoaches: Record<string, Coaches> = {};
  const warnings = Object.entries(manifest)
    .filter(([, source]) => source.status !== "ok")
    .map(([key]) => `${key}: unavailable`);
  if (manifest[`clay_${season - 1}`]?.status === "ok")
    [, priorCoaches] = await readClay(
      sourcePath(raw, manifest, `clay_${season - 1}`),
      season - 1,
    );
  else warnings.push("Prior coaching comparison unavailable.");
  let context = JSON.parse(
    await readFile(
      options.contextPath ??
        fileURLToPath(
          new URL("../src/data/draft-context.json", import.meta.url),
        ),
      "utf8",
    ),
  ) as DraftContext;
  if (context.season !== season) {
    context = { season, reviewed_at: null, players: {}, teams: {} };
    warnings.push("No editorial review for this season.");
  }
  let adp: Record<string, number> = {};
  if (manifest.fp_adp?.status === "ok") {
    try {
      adp = await readAdp(sourcePath(raw, manifest, "fp_adp"));
    } catch (error) {
      warnings.push(
        `ADP unavailable: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  const fpPoints: Record<string, number> = {};
  for (const pos of ["qb", "rb", "wr", "te"])
    if (manifest[`fp_${pos}`]?.status === "ok")
      Object.assign(
        fpPoints,
        await readFpPoints(sourcePath(raw, manifest, `fp_${pos}`)),
      );
  const date = /^(\d{1,2})\/(\d{1,2})$/.exec(rankings.last_updated);
  if (!date) throw new Error("Invalid ranking publication date.");
  const sourceDate = isoDate(season, Number(date[1]), Number(date[2]));
  manifest.fp_rank.published_at = sourceDate;
  manifest[`clay_${season}`].published_at = clayDate;
  if (manifest.fp_adp) manifest.fp_adp.usable_rows = Object.keys(adp).length;
  const history = historicalStats(
    await Promise.all(
      [season - 3, season - 2, season - 1].map((year) =>
        readFrame(raw, manifest, `stats_${year}`),
      ),
    ),
  );
  const injuries = injuryHistory(
    await Promise.all(
      [season - 2, season - 1].map((year) =>
        readFrame(raw, manifest, `injuries_${year}`),
      ),
    ),
  );
  const opportunity = opportunityStats(
    await readFrame(raw, manifest, `opportunity_${season - 1}`),
  );
  const [players, baselines] = rankPlayers(
    assemblePlayers({
      season,
      ids: await readFrame(raw, manifest, "ids"),
      sleepers: JSON.parse(
        await readFile(sourcePath(raw, manifest, "sleeper_players"), "utf8"),
      ) as Record<string, Row>,
      rankings,
      market,
      adp,
      history,
      injuries,
      opportunity,
      projections,
      coaches,
      prior_coaches: priorCoaches,
      context,
      fp_points: fpPoints,
    }),
    league,
  );
  const news = await fetchNews(raw, rankings.players, newsLimit, offline);
  for (const player of players) {
    player.news = news[player.id] ?? null;
    if (player.context.injury) player.injury = player.context.injury;
  }
  const missing = players
    .filter(
      (p) => p.ecr <= 100 && isSkillPosition(p.pos) && !p.gsis_id && !p.rookie,
    )
    .map((p) => p.name);
  if (missing.length > 5)
    throw new Error(`Player identity matching failed: ${missing.join(", ")}`);
  if (missing.length)
    warnings.push(`No historical identity match: ${missing.join(", ")}`);
  warnings.push(
    "ADP access is partial. Market rank is an ordering proxy, not an average pick or availability probability.",
    "Injury reports are incomplete; games without box-score statistics are not automatically injury absences.",
    "Historical injury-feed documentation says coverage stopped after 2024. A 2025 file was available on this run; its records lack modification timestamps and are supporting evidence only.",
    "Rankings are a transparent heuristic, not a calibrated outcome forecast. News headlines do not automatically change projections.",
    "Editorial notes have a fixed review date. Refreshing feeds does not re-review those notes.",
  );
  return {
    season,
    built_at: new Date().toISOString(),
    ranking_date: sourceDate,
    projection_date: clayDate,
    editorial_date: context.reviewed_at,
    offline,
    model: MODEL_VERSION,
    league: league.toDict(),
    players,
    teams: coaches,
    prior_teams: priorCoaches,
    team_notes: context.teams,
    baselines,
    sources: manifest,
    warnings,
    coverage: {
      players: players.length,
      teams: Object.keys(coaches).length,
      projections: players.filter((p) => p.projection !== null).length,
      history: players.filter((p) => Object.keys(p.history).length).length,
      injury_history: players.filter((p) => p.injury_history.length).length,
      headlines: Object.values(news).filter((n) => n.status === "ok").length,
      adp: Object.keys(adp).length,
      market_order: players.filter((p) => p.market_rank !== null).length,
    },
  };
}
/** Reject NaN/Infinity rather than quietly serializing broken model values as null. */
export function boardJson(value: unknown, indent?: number): string {
  return JSON.stringify(
    value,
    (_key, item: unknown) => {
      if (typeof item === "number" && !Number.isFinite(item))
        throw new Error("Cannot write non-finite board data.");
      return item;
    },
    indent,
  );
}
export async function writeBoard(board: Board, root: string): Promise<void> {
  const payload = boardJson(board);
  const fields = [
    "rank",
    "name",
    "pos",
    "team",
    "bye",
    "ecr_tier",
    "ecr",
    "market_rank",
    "adp",
    "plan_points",
    "vor",
    "weighted_ppg",
    "history_signal",
    "status",
    "injury",
    "rookie",
    "coach_changed",
    "news_url",
  ] as const;
  const cell = (value: unknown): string => {
    const text =
      value == null
        ? ""
        : typeof value === "boolean"
          ? value
            ? "True"
            : "False"
          : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const csv =
    [
      fields.join(","),
      ...board.players.map((player) =>
        fields.map((field) => cell(player[field])).join(","),
      ),
    ].join("\r\n") + "\r\n";
  const audit = boardJson(
    {
      coverage: board.coverage,
      sources: board.sources,
      warnings: board.warnings,
    },
    2,
  );
  await mkdir(root, { recursive: true });
  // JSON is the canonical app input, replaced only after a complete successful build.
  await atomicWrite(join(root, "draft-board.csv"), csv);
  await atomicWrite(join(root, "source-audit.json"), audit);
  await atomicWrite(join(root, "draft-board.json"), payload);
}
export async function main(args = process.argv.slice(2)): Promise<void> {
  const { values } = parseArgs({
    args,
    options: {
      season: { type: "string", default: String(new Date().getUTCFullYear()) },
      output: { type: "string", default: "data/draft" },
      raw: { type: "string" },
      offline: { type: "boolean", default: false },
      "news-limit": { type: "string", default: String(DEFAULT_NEWS_LIMIT) },
      teams: { type: "string", default: "12" },
      rb: { type: "string", default: "2" },
      wr: { type: "string", default: "2" },
      te: { type: "string", default: "1" },
      flex: { type: "string", default: "1" },
      bench: { type: "string", default: "6" },
      kicker: { type: "string", default: "1" },
      dst: { type: "string", default: "1" },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
    allowPositionals: false,
  });
  if (values.help) {
    console.log(
      "Usage: npx tsx scripts/build-board.ts [--season YEAR] [--offline] [--output data/draft] [--raw SAVED_RAW_DIR] [--news-limit 180] [--teams 12 --rb 2 --wr 2 --te 1 --flex 1 --bench 6 --kicker 1 --dst 1]\nOffline rebuilds retain original source/news dates. Writes JSON, CSV, and source audit; the Next app provides the UI.",
    );
    return;
  }
  const slots = Object.fromEntries(
    (
      ["teams", "rb", "wr", "te", "flex", "bench", "kicker", "dst"] as const
    ).map((key) => [key, Number(values[key])]),
  );
  const board = await buildBoard(
    values.output!,
    Number(values.season),
    new League(slots),
    values.offline,
    Number(values["news-limit"]),
    { rawRoot: values.raw },
  );
  await writeBoard(board, values.output!);
  console.log(JSON.stringify(board.coverage, null, 2));
  console.log(`Board: ${resolve(values.output!, "draft-board.json")}`);
}
if (
  process.argv[1] &&
  realpathSync(fileURLToPath(import.meta.url)) ===
    realpathSync(resolve(process.argv[1]))
) {
  main().catch((error: unknown) => {
    console.error(
      `Draft board not replaced: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  });
}
