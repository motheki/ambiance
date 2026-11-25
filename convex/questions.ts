import { ConvexError, v } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import { activeSeason, seasonCatalog, Snapshot, ReadBudget } from "./read";
import { observation, unpackPlayer } from "./compact";
import { valueOf } from "./nflverse/model_metrics";
import { metricFor, parseNflQuestion, NflQuestionError } from "../src/lib/nfl-question-parser";
import { compactName, type StatisticRow } from "../src/lib/convex-model";
import type { NflPlayer, NflTeam } from "../src/lib/nfl-types";
import type { NflQuestionResult, QuestionPlayerMatch } from "../src/lib/nfl-question-types";
import { source } from "./validators";
import { LEADER_METRICS, LEADER_ROWS, storedLeaderMetrics } from "./nflverse/leaders";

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

export async function answer(
  ctx: QueryCtx,
  question: string,
  requested?: number,
  options: { precomputed?: boolean } = {},
): Promise<NflQuestionResult> {
  const parsed = parseNflQuestion(question, requested);
  const seasons = parsed.explicitSeason ? [{ season: parsed.season! }] : await seasonCatalog(ctx);
  const teamCache = new Map<number, NflTeam[]>();
  const budget = new ReadBudget();
  // Load metadata only when this question actually visits a season. Cache the
  // promise too: comparisons can request the same season concurrently.
  const readers = new Map<number, Promise<Snapshot | null>>();
  function readerFor(year: number) {
    let reader = readers.get(year);
    if (!reader) {
      reader = activeSeason(ctx, year).then((ref) => (ref ? new Snapshot(ctx, ref, budget) : null));
      readers.set(year, reader);
    }
    return reader;
  }
  type Candidate = Pick<NflPlayer, "id" | "name" | "position" | "team" | "season" | "games">;
  async function teamName(p: Candidate) {
    if (!p.team) return p.team;
    const reader = await readerFor(p.season);
    return (await reader?.team(p.team))?.team.abbreviation ?? p.team;
  }
  async function find(name: string | null, season?: number): Promise<QuestionPlayerMatch[]> {
    const candidates: Candidate[] = [];
    const scopedSeasons =
      season !== undefined || !name
        ? seasons.filter((r) => r.season === (season ?? seasons[0]?.season))
        : seasons;
    for (const { season: year } of scopedSeasons) {
      const reader = await readerFor(year);
      if (!reader) continue;
      if (name) {
        // The verified search records already contain every discovery field.
        // Hydrating grouped player details here re-decodes full season metrics
        // merely to recover the same name/team/position/games.
        candidates.push(
          ...(await reader.names(compactName(name))).map((p) => ({
            ...p,
            season: year,
          })),
        );
      } else {
        const page = await reader.postingSlice(`browse//${parsed.position ?? ""}`, 0, 1001);
        if (page.total > 1000)
          throw new NflQuestionError(
            "QUERY_TOO_BROAD",
            "Add a name, season, or position to narrow this discovery query.",
          );
        for (const id of page.ids) {
          const row = await reader.player(id);
          if (row) candidates.push(unpackPlayer(row.player));
        }
      }
      if (candidates.length > 2000)
        throw new NflQuestionError(
          "QUERY_TOO_BROAD",
          "This historical search is too broad. Specify a season or a full name.",
        );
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
      if (seen.has(p.id)) continue;
      let team = await teamName(p);
      if (parsed.team && team !== parsed.team) {
        // A traded player's last team must not hide an earlier team stint.
        const reader = (await readerFor(p.season))!;
        let teams = teamCache.get(p.season);
        if (!teams) {
          teams = (await reader.teams()).map((r) => r.team);
          teamCache.set(p.season, teams);
        }
        const teamId = teams.find((t) => t.abbreviation === parsed.team)?.id;
        const teamRow = teamId ? await reader.team(teamId) : null;
        let membership = false;
        for (const hash of teamRow?.roster ?? []) {
          const page = await reader.hash(hash);
          if (page.kind === "players" && page.items.some((row) => row.id === p.id))
            membership = true;
        }
        if (!membership) continue;
        team = parsed.team;
      }
      seen.add(p.id);
      matches.push({
        playerId: p.id,
        name: p.name,
        position: p.position,
        season: p.season,
        team,
      });
    }
    const exact = name ? matches.filter((p) => compactName(p.name) === compactName(name)) : [];
    let scoped = exact.length ? exact : matches;
    // Preserve exact-name precedence and only infer positions when needed to
    // disambiguate. Do this before the result limit can discard the right player.
    if (!parsed.discovery && scoped.length > 1) {
      const category = metricFor(parsed).category;
      const positions = ["passing", "ngs_passing", "pfr_passing"].includes(category)
        ? ["QB"]
        : category === "kicking"
          ? ["K", "PK"]
          : category === "punting"
            ? ["P"]
            : [];
      if (positions.length) scoped = scoped.filter((p) => positions.includes(p.position));
    }
    return scoped.slice(0, 12);
  }
  const names = parsed.playerNames ?? (parsed.playerName ? [parsed.playerName] : []);
  const matches: QuestionPlayerMatch[] = [];
  let ambiguous = false;
  for (const name of names.length ? names : parsed.discovery ? [null] : []) {
    let found = await find(name, parsed.season);
    // The UI season is a preference. Retired players still fall back to their
    // historical records; an explicitly named year never falls back silently.
    if (name && !found.length && !parsed.explicitSeason && parsed.season !== undefined)
      found = await find(name);
    if (!parsed.discovery && found.length !== 1) ambiguous = true;
    for (const p of found) if (!matches.some((m) => m.playerId === p.playerId)) matches.push(p);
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
  if (parsed.ambiguousInterceptions && matches.length && matches.every((p) => p.position === "QB"))
    parsed.metric = { key: "interceptions", label: "Interceptions thrown" };
  else if (parsed.ambiguousInterceptions && matches.some((p) => p.position === "QB"))
    throw new NflQuestionError(
      "AMBIGUOUS_STATISTIC",
      "Specify interceptions thrown or defensive interceptions when comparing different positions.",
    );
  const metric = metricFor(parsed);
  const type = parsed.seasonType === "POST" ? 3 : 2;
  const cache = new Map<number, StatisticRow[]>();
  async function observations(year: number): Promise<StatisticRow[]> {
    if (cache.has(year)) return cache.get(year)!;
    const reader = await readerFor(year);
    const rows = reader
      ? (await reader.totals()).flatMap((row) => {
          const value = observation(row, metric, type, parsed.team ?? "", year);
          return value ? [value] : [];
        })
      : [];
    cache.set(year, rows);
    return rows;
  }
  // A plain season leaderboard (no player, team, position, per-game or
  // ascending order, at most LEADER_ROWS rows) is exactly the top of the
  // precomputed leaders of the active snapshot: same qualification, same order.
  const leaderboard =
    options.precomputed !== false &&
    !parsed.career &&
    !names.length &&
    !matches.length &&
    !parsed.team &&
    !parsed.position &&
    !parsed.perGame &&
    parsed.direction !== "asc" &&
    (parsed.limit ?? 10) <= LEADER_ROWS &&
    LEADER_METRICS.some((m) => m.key === metric.key);
  async function stored(year: number): Promise<StatisticRow[] | null> {
    const reader = await readerFor(year);
    if (!reader) return null;
    const doc = await ctx.db
      .query("footballLeaders")
      .withIndex("by_season_and_type", (q) => q.eq("season", year).eq("seasonType", type))
      .unique();
    if (!doc || doc.generation !== reader.ref._id) return null;
    return (storedLeaderMetrics(doc).find((m) => m.key === metric.key)?.rows ?? []).map((row) => ({
      playerId: row.playerId,
      name: row.name,
      position: row.position,
      team: row.team,
      season: year,
      value: row.value,
      perGame: null,
      qualified: true,
    }));
  }
  async function career(): Promise<StatisticRow[]> {
    if (!matches.length)
      throw new NflQuestionError(
        "QUERY_TOO_BROAD",
        "Recorded career queries require a player name. Choose a season for a leaderboard.",
      );
    const result: StatisticRow[] = [];
    for (const match of matches) {
      let numerator: number | null = null,
        denominator: number | null = null,
        games = 0,
        complete = true;
      for (const { season } of seasons) {
        const reader = await readerFor(season);
        const row = await reader?.scope(match.playerId, type, parsed.team ?? "");
        if (!row) continue;
        budget.check([row], 1);
        games += row.games;
        const n = valueOf(row.metrics, metric.observedKey, metric.category);
        const d = metric.denominator
          ? valueOf(row.metrics, metric.denominator, metric.category)
          : null;
        if (n !== null) numerator = (numerator ?? 0) + n;
        if (d !== null) denominator = (denominator ?? 0) + d;
        complete &&=
          row.completeKeys.includes(`${metric.category}/${metric.observedKey}`) &&
          (!metric.denominator ||
            row.completeKeys.includes(`${metric.category}/${metric.denominator}`));
      }
      if (
        (numerator !== null && !Number.isFinite(numerator)) ||
        (denominator !== null && !Number.isFinite(denominator))
      )
        throw new Error("NONFINITE_CAREER_STATISTIC");
      if (
        numerator === null ||
        (metric.denominator && (!complete || denominator === null || denominator <= 0))
      )
        continue;
      const value = metric.denominator
        ? (numerator / denominator!) * (metric.multiplier ?? 1)
        : numerator;
      if (!Number.isFinite(value)) throw new Error("NONFINITE_CAREER_STATISTIC");
      result.push({
        ...match,
        value,
        perGame: games ? value / games : null,
        qualified: !metric.denominator || denominator! >= (metric.minimumSamples ?? 1),
      });
    }
    return result;
  }
  let season = parsed.season;
  if (!parsed.explicitSeason && (season === undefined || matches.length)) {
    const preferred = !parsed.career ? parsed.season : undefined;
    const years = seasons.map((r) => r.season);
    if (preferred !== undefined) {
      const index = years.indexOf(preferred);
      if (index !== -1) years.splice(index, 1);
      years.unshift(preferred);
    }
    season = undefined;
    for (const year of years) {
      const reader = await readerFor(year);
      if (
        !reader ||
        (year !== preferred && !reader.ref.availableMetrics.includes(`${metric.key}/${type}`))
      )
        continue;
      const present = matches.length
        ? await Promise.all(
            matches.map(async (m) => {
              const row = (await reader.totals(m.playerId))[0];
              return row ? observation(row, metric, type, parsed.team ?? "", year) : null;
            }),
          )
        : leaderboard
          ? // availableMetrics already records that the season has an observation.
            [true]
          : await observations(year);
      if (present.length && (parsed.career ? present.some(Boolean) : present.every(Boolean))) {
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
  let values = (
    await (parsed.career
      ? career()
      : leaderboard
        ? ((await stored(season)) ?? observations(season))
        : observations(season))
  )
    .filter(
      (r) => (!parsed.position || r.position === parsed.position) && (names.length || r.qualified),
    )
    .map((r) => ({ ...r, value: parsed.perGame ? r.perGame : r.value }))
    .filter((r): r is StatisticRow => r.value !== null && Number.isFinite(r.value));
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
    .filter((r) => !matches.length || matches.some((m) => m.playerId === r.playerId))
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
    sources: parsed.career
      ? [
          ...new Map(
            (
              await Promise.all(
                seasons.map(async (s) => (await readerFor(s.season))?.ref.metadata.sources ?? []),
              )
            )
              .flat()
              .map((s) => [`${s.url}/${s.retrievedAt}`, s]),
          ).values(),
        ]
      : ((await readerFor(season))?.ref.metadata.sources ?? []),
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
