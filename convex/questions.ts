import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import { publication, view } from "./read";
import {
  metricFor,
  parseNflQuestion,
  NflQuestionError,
} from "../src/lib/nfl-question-parser";
import {
  compactName,
  statisticsKey,
  type SeasonView,
  type StatisticRow,
  type PlayerHistoryView,
} from "../src/lib/convex-model";
import type { NflPlayer, NflTeam } from "../src/lib/nfl-types";
import type {
  NflQuestionResult,
  QuestionPlayerMatch,
} from "../src/lib/nfl-question-types";
import { source } from "./validators";

const matchValidator = v.object({
  playerId: v.string(),
  name: v.string(),
  position: v.string(),
  team: v.union(v.string(), v.null()),
  season: v.number(),
});
const resultValidator = v.object({
  kind: v.optional(v.union(v.literal("statistics"), v.literal("players"))),
  scope: v.optional(v.string()),
  matches: v.optional(v.array(matchValidator)),
  title: v.string(),
  season: v.number(),
  metric: v.object({ key: v.string(), label: v.string() }),
  rows: v.array(
    matchValidator.omit("season").extend({
      season: v.optional(v.number()),
      rank: v.number(),
      value: v.number(),
    }),
  ),
  explanation: v.string(),
  sources: v.array(source),
});

async function answer(
  ctx: QueryCtx,
  question: string,
  requested?: number,
): Promise<NflQuestionResult> {
  const parsed = parseNflQuestion(question, requested);
  const active = await publication(ctx);
  const pub = active.publication;
  const seasons = (await view<SeasonView[]>(ctx, pub, "seasons")) ?? [];
  const teamCache = new Map<number, NflTeam[]>();
  const historyBudget = { remaining: 8 * 1024 * 1024 };
  async function teamName(p: NflPlayer) {
    let teams = teamCache.get(p.season);
    if (!teams) {
      teams = (await view<NflTeam[]>(ctx, pub, `teams/${p.season}`)) ?? [];
      teamCache.set(p.season, teams);
    }
    return teams.find((t) => t.id === p.team)?.abbreviation ?? p.team;
  }
  async function find(
    name: string | null,
    season?: number,
  ): Promise<QuestionPlayerMatch[]> {
    let candidates: NflPlayer[] = [];
    // A season projection is already bounded to 4,000 players. Search within it
    // before considering historical names, so unrelated eras cannot crowd it out.
    if (season !== undefined || !name) {
      candidates =
        (await view<NflPlayer[]>(
          ctx,
          pub,
          `players/${season ?? seasons[0]?.season}`,
        )) ?? [];
    } else {
      const names = await ctx.db
        .query("footballNames")
        .withSearchIndex("search_name", (q) =>
          q.search("searchName", compactName(name)).eq("publication", pub),
        )
        .take(1001);
      if (names.length > 1000)
        throw new NflQuestionError(
          "QUERY_TOO_BROAD",
          "This historical search is too broad. Specify a season or a full name.",
        );
      for (const item of names) {
        const h = await view<PlayerHistoryView>(
          ctx,
          pub,
          `history/${item.playerId}`,
          historyBudget,
        );
        if (h) candidates.push(...h.seasonStats);
      }
    }
    const matches: QuestionPlayerMatch[] = [];
    const seen = new Set<string>();
    candidates.sort(
      (a, b) =>
        b.season - a.season ||
        (b.games ?? -1) - (a.games ?? -1) ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );
    for (const p of candidates) {
      if (
        (season !== undefined && p.season !== season) ||
        (parsed.position && p.position !== parsed.position) ||
        (name && !compactName(p.name).includes(compactName(name)))
      )
        continue;
      const team = await teamName(p);
      if ((parsed.team && team !== parsed.team) || seen.has(p.id)) continue;
      seen.add(p.id);
      matches.push({
        playerId: p.id,
        name: p.name,
        position: p.position,
        season: p.season,
        team,
      });
    }
    const exact = name
      ? matches.filter((p) => compactName(p.name) === compactName(name))
      : [];
    let scoped = exact.length ? exact : matches;
    // Preserve exact-name precedence and only infer positions when needed to
    // disambiguate. Do this before the result limit can discard the right player.
    if (!parsed.discovery && scoped.length > 1) {
      const category = metricFor(parsed).category;
      const positions = ["passing", "ngs_passing", "pfr_passing"].includes(
        category,
      )
        ? ["QB"]
        : category === "kicking"
          ? ["K", "PK"]
          : category === "punting"
            ? ["P"]
            : [];
      if (positions.length)
        scoped = scoped.filter((p) => positions.includes(p.position));
    }
    return scoped.slice(0, 12);
  }
  const names =
    parsed.playerNames ?? (parsed.playerName ? [parsed.playerName] : []);
  const matches: QuestionPlayerMatch[] = [];
  let ambiguous = false;
  for (const name of names.length ? names : parsed.discovery ? [null] : []) {
    let found = await find(name, parsed.season);
    // The UI season is a preference. Retired players still fall back to their
    // historical records; an explicitly named year never falls back silently.
    if (
      name &&
      !found.length &&
      !parsed.explicitSeason &&
      parsed.season !== undefined
    )
      found = await find(name);
    if (!parsed.discovery && found.length !== 1) ambiguous = true;
    for (const p of found)
      if (!matches.some((m) => m.playerId === p.playerId)) matches.push(p);
  }
  if (parsed.discovery || ambiguous)
    return {
      kind: "players",
      title: ambiguous ? "Choose a player" : "Player matches",
      season: parsed.season ?? matches[0]?.season ?? seasons[0]?.season ?? 2026,
      metric: parsed.metric,
      rows: [],
      sources: [],
      matches,
      explanation: ambiguous
        ? matches.length
          ? "More than one player may match. Open a profile, or ask again using a full name and season."
          : "No matching player found. Try a surname, a full name, or another season."
        : "Open a player to explore season, game, and advanced statistics.",
    };
  if (
    parsed.ambiguousInterceptions &&
    matches.length &&
    matches.every((p) => p.position === "QB")
  )
    parsed.metric = { key: "interceptions", label: "Interceptions thrown" };
  else if (
    parsed.ambiguousInterceptions &&
    matches.some((p) => p.position === "QB")
  )
    throw new NflQuestionError(
      "AMBIGUOUS_STATISTIC",
      "Specify interceptions thrown or defensive interceptions when comparing different positions.",
    );
  const metric = metricFor(parsed);
  const type = parsed.seasonType === "POST" ? 3 : 2;
  const available =
    (await view<number[]>(ctx, pub, `metricSeasons/${metric.key}/${type}`)) ??
    [];
  const cache = new Map<number, StatisticRow[]>();
  async function observations(year: number) {
    if (!cache.has(year))
      cache.set(
        year,
        (await view<StatisticRow[]>(
          ctx,
          pub,
          statisticsKey(metric.key, year, type, parsed.team),
        )) ?? [],
      );
    return cache.get(year)!;
  }
  let season = parsed.season;
  if (!parsed.explicitSeason && (season === undefined || matches.length)) {
    const years =
      parsed.season !== undefined && !parsed.career
        ? [parsed.season, ...available.filter((y) => y !== parsed.season)]
        : available;
    season = undefined;
    for (const year of years) {
      const rows = await observations(year);
      if (
        rows.length &&
        (!matches.length ||
          (parsed.career
            ? matches.some((m) => rows.some((r) => r.playerId === m.playerId))
            : matches.every((m) =>
                rows.some((r) => r.playerId === m.playerId),
              )))
      ) {
        season = year;
        break;
      }
    }
  }
  if (season === undefined || !Number.isInteger(season) || season < 1920)
    throw new NflQuestionError(
      "NO_DATA",
      "No season has this statistic yet. Try another statistic or choose a year.",
    );
  let values = (await observations(parsed.career ? 0 : season))
    .filter(
      (r) =>
        (!parsed.position || r.position === parsed.position) &&
        (names.length || r.qualified),
    )
    .map((r) => ({ ...r, value: parsed.perGame ? r.perGame : r.value }))
    .filter(
      (r): r is StatisticRow => r.value !== null && Number.isFinite(r.value),
    );
  const direction = parsed.direction === "asc" ? 1 : -1;
  values = values.sort(
    (a, b) =>
      direction * (a.value - b.value) ||
      a.name.localeCompare(b.name) ||
      a.playerId.localeCompare(b.playerId),
  );
  let rank = 0;
  let previous: number | undefined;
  const ranked = values.map((r, i) => {
    if (previous !== r.value) rank = i + 1;
    previous = r.value;
    return {
      playerId: r.playerId,
      name: r.name,
      team: parsed.team ?? r.team,
      position: r.position,
      season: r.season,
      value: r.value,
      rank,
    };
  });
  const rows = ranked
    .filter(
      (r) => !matches.length || matches.some((m) => m.playerId === r.playerId),
    )
    .slice(0, parsed.limit ?? 10);
  const scope = parsed.career
    ? "Recorded career"
    : `${season} ${parsed.seasonType === "POST" ? "postseason" : "regular season"}`;
  const label = metric.label + (parsed.perGame ? " per game" : "");
  const qualification =
    metric.denominator && !names.length
      ? ` Minimum ${metric.minimumSamples} ${metric.denominator === "receptions" ? "receptions" : "attempts"}.`
      : "";
  const fallback =
    !parsed.career && parsed.season !== undefined && parsed.season !== season
      ? `No matching observation in ${parsed.season}; showing the latest matching season, ${season}. `
      : "";
  return {
    kind: "statistics",
    title: `${names.length ? rows.map((r) => r.name).join(" vs ") || names.join(" vs ") : parsed.team ? `${parsed.team} leaders` : "Leaders"} · ${label}`,
    season,
    metric: { key: metric.key, label },
    rows,
    sources: seasons.find((s) => s.season === season)?.sources ?? [],
    scope,
    explanation: rows.length
      ? `${fallback}${scope}${parsed.position ? ` · ${parsed.position}` : ""}${parsed.team ? ` · ${parsed.team} production only` : ""}. ${metric.source === "enrichment" ? "Season observations; rates are not added across games." : parsed.perGame ? "Totals divided by recorded appearances, including games without a recorded value for this statistic." : parsed.career ? "Totals across available seasons; historical coverage can be incomplete." : "Season totals from recorded games."} ${names.length ? "" : `Up to ${parsed.limit ?? 10} players, ${parsed.direction === "asc" ? "lowest" : "highest"} first; ties share a rank.`}${qualification} Missing values are excluded.`.trim()
      : `No matching ${label.toLowerCase()} data for ${season}. Try another season or statistic. Missing data is not zero.`,
  };
}
export const ask = query({
  args: { question: v.string(), season: v.optional(v.number()) },
  returns: resultValidator,
  handler: async (ctx, args) => {
    try {
      return await answer(ctx, args.question, args.season);
    } catch (error) {
      if (error instanceof NflQuestionError)
        throw new ConvexError({
          code: error.code,
          message: error.message,
          status: error.status,
        });
      throw error;
    }
  },
});
