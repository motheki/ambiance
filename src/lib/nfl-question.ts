/** Natural-language vocabulary maps to a bounded plan; request text is never SQL. */
import {
  atomic,
  createConnection,
  type ClientFactory,
  type Environment,
  type SqlClient,
} from "./motherduck";
import { ANALYTICS, STAGE } from "./football/sql";
import { NflError, validateNflSeason } from "./nflread";
import { QUESTION_METRICS, type QuestionMetric } from "./nfl-question-catalog";
import type {
  NflQuestionResult,
  QuestionPlayerMatch,
} from "./nfl-question-types";

export class NflQuestionError extends NflError {
  constructor(
    code = "UNSUPPORTED_QUESTION",
    message = "Try a player name, a season leaderboard, or a comparison: ‘Derrick Henry yards after contact in 2024’ or ‘Compare Mahomes and Allen passing yards in 2024’.",
  ) {
    super(code, 400);
    this.message = message;
  }
}
export interface ParsedNflQuestion {
  metric: { key: string; label: string };
  season?: number;
  playerName: string | null;
  playerNames?: string[];
  explicitSeason?: boolean;
  career?: boolean;
  perGame?: boolean;
  seasonType?: "REG" | "POST";
  position?: string;
  team?: string;
  limit?: number;
  direction?: "asc" | "desc";
  discovery?: boolean;
  ambiguousInterceptions?: boolean;
}
const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
const compactName = (name: string) => normalize(name).replace(/[^a-z0-9]/g, "");
const escaped = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const vocabulary = QUESTION_METRICS.flatMap((metric) =>
  metric.aliases.map((alias) => ({ metric, alias })),
).sort((a, b) => b.alias.length - a.alias.length);
const TEAMS: Record<string, string[]> = {
  ARI: ["arizona cardinals", "cardinals"],
  ATL: ["atlanta falcons", "falcons"],
  BAL: ["baltimore ravens", "ravens"],
  BUF: ["buffalo bills", "bills"],
  CAR: ["carolina panthers", "panthers"],
  CHI: ["chicago bears", "bears"],
  CIN: ["cincinnati bengals", "bengals"],
  CLE: ["cleveland browns", "browns"],
  DAL: ["dallas cowboys", "cowboys"],
  DEN: ["denver broncos", "broncos"],
  DET: ["detroit lions", "lions"],
  GB: ["green bay packers", "packers"],
  HOU: ["houston texans", "texans"],
  IND: ["indianapolis colts", "colts"],
  JAX: ["jacksonville jaguars", "jaguars"],
  KC: ["kansas city chiefs", "chiefs"],
  LAC: ["los angeles chargers", "san diego chargers", "chargers"],
  LA: ["los angeles rams", "st louis rams", "rams", "lar"],
  LV: ["las vegas raiders", "oakland raiders", "raiders"],
  MIA: ["miami dolphins", "dolphins"],
  MIN: ["minnesota vikings", "vikings"],
  NE: ["new england patriots", "patriots"],
  NO: ["new orleans saints", "saints"],
  NYG: ["new york giants", "giants"],
  NYJ: ["new york jets", "jets"],
  PHI: ["philadelphia eagles", "eagles"],
  PIT: ["pittsburgh steelers", "steelers"],
  SEA: ["seattle seahawks", "seahawks"],
  SF: ["san francisco 49ers", "49ers", "niners"],
  TB: ["tampa bay buccaneers", "buccaneers", "bucs"],
  TEN: ["tennessee titans", "titans"],
  WAS: [
    "washington commanders",
    "commanders",
    "washington football team",
    "redskins",
    "wsh",
  ],
};
const POSITIONS: Record<string, string> = {
  quarterbacks: "QB",
  quarterback: "QB",
  qbs: "QB",
  qb: "QB",
  "running backs": "RB",
  "running back": "RB",
  rbs: "RB",
  rb: "RB",
  "wide receivers": "WR",
  "wide receiver": "WR",
  receivers: "WR",
  wrs: "WR",
  wr: "WR",
  "tight ends": "TE",
  "tight end": "TE",
  tes: "TE",
  te: "TE",
  kickers: "K",
  kicker: "K",
  punters: "P",
  punter: "P",
  linebackers: "LB",
  linebacker: "LB",
  cornerbacks: "CB",
  cornerback: "CB",
  safeties: "S",
  safety: "S",
};
const clean = (text: string) => text.replace(/\s+/g, " ").trim();
const validName = (name: string) =>
  /^[a-z][a-z.'-]*(?: [a-z][a-z.'-]*){0,4}$/.test(name) &&
  !/\b(who|what|how|when|where|since|before|after|between|against|under|over|more|less|than|game|week|last|this|yards|touchdowns|select|from|players|leaders|stats|statistics|and|or|with|have|had|did|does|the|in|for)\b/.test(
    name,
  );

export function parseNflQuestion(
  question: string,
  defaultSeason?: number,
): ParsedNflQuestion {
  if (typeof question !== "string" || question.length > 200 || !question.trim())
    throw new NflQuestionError();
  if (defaultSeason !== undefined) validateNflSeason(defaultSeason);
  let text = normalize(question)
    .replace(/[?!]+$/, "")
    .replace(/\btds?\b/g, "touchdowns")
    .replace(/\byds?\b/g, "yards")
    .replace(/\bints?\b/g, "interceptions")
    .replace(
      /^(how many )(yards|touchdowns)( did .+? )(?:throw|pass for)(.*)$/,
      "$1passing $2$3have$4",
    )
    .replace(
      /^(how many )(yards|touchdowns)( did .+? )(?:rush for|run for)(.*)$/,
      "$1rushing $2$3have$4",
    )
    .replace(
      /^(how many )(yards|touchdowns)( did .+? )(?:catch|receive)(.*)$/,
      "$1receiving $2$3have$4",
    );
  const now = new Date();
  const currentSeason = now.getUTCFullYear() - (now.getUTCMonth() < 2 ? 1 : 0);
  text = text
    .replace(/\bthis (?:season|year)\b/g, String(currentSeason))
    .replace(/\blast (?:season|year)\b/g, String(currentSeason - 1));
  if (
    /[;<>={}]/.test(text) ||
    /--|\/\*|\b(select|drop table|delete|insert|update|union|preseason|since|between|against|home|away|week|weeks)\b/.test(
      text,
    )
  )
    throw new NflQuestionError();
  let season = defaultSeason;
  const years = text.match(/\b\d{4}\b/g) ?? [];
  if (years.length > 1)
    throw new NflQuestionError(
      "UNSUPPORTED_RANGE",
      "Choose one season, or ask for career totals. Year ranges are not supported yet.",
    );
  if (years.length) {
    season = validateNflSeason(Number(years[0]));
    text = clean(
      text.replace(
        new RegExp(
          `(?:(?:in|for|during|from) (?:the )?)?\\b${years[0]}\\b(?: season)?`,
        ),
        " ",
      ),
    );
  }
  const career = /\b(career|all[- ]time)\b/.test(text);
  if (career && years.length)
    throw new NflQuestionError(
      "CONFLICTING_SCOPE",
      "Choose either career totals or a single season.",
    );
  text = clean(
    text.replace(/\b(career|all[- ]time|regular[- ]season)\b/g, " "),
  );
  const seasonType = /\b(playoffs?|postseason|post-season)\b/.test(text)
    ? "POST"
    : "REG";
  text = clean(text.replace(/\b(playoffs?|postseason|post-season)\b/g, " "));
  const perGame = /\bper game\b/.test(text);
  text = clean(text.replace(/\bper game\b/g, " "));
  const matched = vocabulary.find(({ alias }) =>
    new RegExp(`\\b${escaped(alias)}\\b`).test(text),
  );
  let metric = matched?.metric;
  const ambiguousInterceptions =
    matched?.alias === "interceptions" || matched?.alias === "picks";
  if (matched)
    text = clean(
      text.replace(new RegExp(`\\b${escaped(matched.alias)}\\b`), " @metric "),
    );
  if (
    vocabulary.some(({ alias }) =>
      new RegExp(`\\b${escaped(alias)}\\b`).test(text),
    )
  )
    throw new NflQuestionError(
      "MULTIPLE_METRICS",
      "Compare players using one statistic at a time.",
    );
  let team: string | undefined;
  for (const [abbreviation, aliases] of Object.entries(TEAMS)) {
    for (const alias of [...aliases, abbreviation.toLowerCase()].sort(
      (a, b) => b.length - a.length,
    )) {
      const pattern = new RegExp(
        `\\b(?:(?:for|on|from|among) (?:the )?)?${escaped(alias)}(?: players)?\\b`,
      );
      if (pattern.test(text)) {
        if (team && team !== abbreviation)
          throw new NflQuestionError(
            "MULTIPLE_TEAMS",
            "Choose one team for a leaderboard.",
          );
        team = abbreviation;
        text = clean(text.replace(pattern, " "));
        break;
      }
    }
  }
  let position: string | undefined;
  for (const [alias, code] of Object.entries(POSITIONS)) {
    const pattern = new RegExp(`\\b(?:among |for )?${escaped(alias)}\\b`);
    if (pattern.test(text)) {
      if (position && position !== code)
        throw new NflQuestionError(
          "MULTIPLE_POSITIONS",
          "Choose one position for a leaderboard.",
        );
      position = code;
      text = clean(text.replace(pattern, " "));
    }
  }
  const limitMatch = text.match(/\btop (\d{1,3})\b/);
  const limit = limitMatch ? Number(limitMatch[1]) : 10;
  if (limit < 1 || limit > 50)
    throw new NflQuestionError(
      "INVALID_LIMIT",
      "Ask for between 1 and 50 players.",
    );
  text = text.replace(/\btop \d{1,3}\b/, "top");
  const direction = /\b(fewest|lowest|least)\b/.test(text) ? "asc" : "desc";
  if (
    metric?.source === "enrichment" &&
    (career || perGame || seasonType === "POST" || team)
  )
    throw new NflQuestionError(
      "UNSUPPORTED_STAT_SCOPE",
      "Advanced statistics are available as single regular-season observations, without team, career, or per-game aggregation.",
    );
  if (metric?.source === "derived" && perGame)
    throw new NflQuestionError(
      "UNSUPPORTED_STAT_SCOPE",
      "This statistic is already a rate. Remove ‘per game’.",
    );
  if (career && team)
    throw new NflQuestionError(
      "UNSUPPORTED_STAT_SCOPE",
      "Choose a season for team-specific statistics.",
    );
  text = clean(
    text.replace(
      /^(?:please )?(?:can you |could you )?(?:show me |show |tell me |give me |find |search for |look up )/,
      "",
    ),
  );
  text = clean(
    text
      .replace(/^what (?:are|were|is|was) (?:the )?/, "")
      .replace(/^how (?:many|much) /, ""),
  );
  const leaderPattern =
    /^(?:(?:who (?:had|has)(?: the)? (?:most|fewest|least|highest|lowest)|who led(?: the nfl)? in|(?:the )?(?:top|most|fewest|least|highest|lowest)|(?:the )?leaders? (?:in|for)) )?@metric(?: leaders?| leaderboard| rankings?)?$/;
  if (ambiguousInterceptions && position === "QB")
    metric = QUESTION_METRICS.find((item) => item.key === "interceptions");
  const common: ParsedNflQuestion = {
    metric: metric
      ? { key: metric.key, label: metric.label }
      : { key: "profile", label: "Player profiles" },
    season,
    playerName: null,
    ...(years.length ? { explicitSeason: true } : {}),
    ...(career ? { career: true } : {}),
    ...(perGame ? { perGame: true } : {}),
    ...(seasonType === "POST" ? { seasonType } : {}),
    ...(team ? { team } : {}),
    ...(position ? { position } : {}),
    ...(limit !== 10 ? { limit } : {}),
    ...(direction !== "desc" ? { direction } : {}),
    ...(ambiguousInterceptions ? { ambiguousInterceptions: true } : {}),
  };
  if (metric && leaderPattern.test(text)) return common;
  text = clean(
    text
      .replace(/^compare /, "")
      .replace(
        /^(?:@metric (?:did|does) )(.+?) (?:have|record|gain|throw|get|score)$/,
        "$1",
      )
      .replace(/^@metric (?:for|by|of) /, "")
      .replace(/(?:'s|')? @metric$/, "")
      .replace(/^@metric /, "")
      .replace(/ (?:in|for) @metric$/, ""),
  );
  if (!metric) {
    if (career || perGame || seasonType === "POST")
      throw new NflQuestionError();
    text = clean(
      text
        .replace(/(?:'s)? (?:stats|statistics|profile)$/, "")
        .replace(/^(?:stats|statistics|profile) (?:for|of) /, ""),
    );
    if (
      text === "players" ||
      text === "roster" ||
      (!text && (position || team))
    )
      text = "";
    if (text && !validName(text)) throw new NflQuestionError();
    if (!text && !position && !team) throw new NflQuestionError();
    return { ...common, playerName: text || null, discovery: true };
  }
  const names = text
    .split(/\s+(?:and|vs\.?|versus)\s+/)
    .map((name) => name.trim().replace(/'s$/, ""));
  if (
    !names.length ||
    names.length > 3 ||
    names.some((name) => !validName(name))
  )
    throw new NflQuestionError();
  return {
    ...common,
    playerName: names[0],
    ...(names.length > 1 ? { playerNames: names } : {}),
  };
}

function metricFor(parsed: ParsedNflQuestion): QuestionMetric {
  const metric = QUESTION_METRICS.find(
    (value) => value.key === parsed.metric.key,
  );
  if (!metric) throw new NflQuestionError();
  return metric;
}
function observationSql(metric: QuestionMetric, parsed: ParsedNflQuestion) {
  // All interpolated keys are selected from this module's catalog, never input text.
  if (metric.source === "enrichment")
    return `SELECT e.player_id,e.season,try_cast(j.value->>'value' AS DOUBLE) AS value FROM ${ANALYTICS}.player_enrichment e,json_each(e.metrics) j WHERE e.season=$1 AND (j.value->>'key')='${metric.observedKey}'`;
  const keys = metric.denominator
    ? `'${metric.observedKey}','${metric.denominator}'`
    : `'${metric.observedKey}'`;
  const value = metric.denominator
    ? `sum(value) FILTER (WHERE key='${metric.observedKey}') / nullif(sum(value) FILTER (WHERE key='${metric.denominator}'),0) * ${metric.multiplier ?? 1}`
    : "sum(value)";
  const source = parsed.team
    ? `SELECT p.player_id,p.season,(j.value->>'key') AS key,try_cast(j.value->>'value' AS DOUBLE) AS value FROM ${STAGE}.game_players p,json_each(p.metrics) j JOIN ${STAGE}.teams t ON p.team_id=t.id AND p.season=t.season WHERE p.season=$1 AND p.season_type=$2 AND upper(t.payload->>'abbreviation')=$4 AND (j.value->>'category')='${metric.category}' AND (j.value->>'key') IN (${keys})`
    : `SELECT player_id,season,key,value FROM ${ANALYTICS}.player_metrics WHERE ($1::INTEGER IS NULL OR season=$1) AND season_type=$2 AND category='${metric.category}' AND key IN (${keys})`;
  return `SELECT player_id,max(season) AS season,${value} AS value FROM (${source}) GROUP BY player_id${parsed.career ? "" : ",season"}${metric.denominator && !parsed.playerName ? ` HAVING sum(value) FILTER(WHERE key='${metric.denominator}')>=${metric.minimumSamples ?? 1}` : ""}`;
}
export function nflQuestionPlan(
  parsed: ParsedNflQuestion,
  season: number,
  playerIds?: string[],
) {
  const metric = metricFor(parsed);
  const scopeSeason = parsed.career ? null : validateNflSeason(season);
  const limit = parsed.limit ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50)
    throw new NflQuestionError();
  const direction = parsed.direction === "asc" ? "ASC" : "DESC";
  const ids = playerIds ?? [];
  const idFilter = ids.length
    ? `id IN (${ids.map((_, i) => `$${i + 5}`).join(",")})`
    : parsed.playerName
      ? `regexp_replace(lower(strip_accents(name)),'[^a-z0-9]','','g')=$5`
      : "TRUE";
  const params: unknown[] = [
    scopeSeason,
    parsed.seasonType === "POST" ? 3 : 2,
    parsed.position ?? null,
    parsed.team ?? null,
    ...(ids.length
      ? ids
      : parsed.playerName
        ? [compactName(parsed.playerName)]
        : []),
  ];
  const perGame = parsed.perGame
    ? `LEFT JOIN (SELECT player_id,count(DISTINCT game_id) AS games FROM ${STAGE}.game_players gp WHERE ($1::INTEGER IS NULL OR season=$1) AND season_type=$2 AND ($4::VARCHAR IS NULL OR team_id IN (SELECT id FROM ${STAGE}.teams WHERE season=$1 AND upper(payload->>'abbreviation')=$4)) GROUP BY player_id) a ON a.player_id=o.player_id`
    : "";
  return {
    sql: `WITH observed AS (${observationSql(metric, parsed)}), identities AS (
    SELECT * FROM ${ANALYTICS}.players WHERE ($1::INTEGER IS NULL OR season=$1) QUALIFY row_number() OVER(PARTITION BY id ORDER BY season DESC)=1
  ), scored AS (
    SELECT p.id,p.name,p.position,p.season,coalesce(t.payload->>'abbreviation',p.team_id) AS team_id,${parsed.perGame ? "o.value/nullif(a.games,0)" : "o.value"} AS value
    FROM observed o JOIN identities p ON p.id=o.player_id LEFT JOIN ${STAGE}.teams t ON p.season=t.season AND p.team_id=t.id ${perGame}
    WHERE ($3::VARCHAR IS NULL OR p.position=$3) AND ($2::INTEGER IN (2,3)) AND ($4::VARCHAR IS NULL OR $4::VARCHAR IS NOT NULL)
  ), ranked AS (SELECT *,rank() OVER(ORDER BY value ${direction}) AS rank FROM scored WHERE value IS NOT NULL AND isfinite(value))
  SELECT id,name,team_id,position,season,value,rank FROM ranked WHERE ${idFilter} ORDER BY value ${direction},name,id LIMIT ${limit}`,
    params,
  };
}

async function findPlayers(
  client: SqlClient,
  parsed: ParsedNflQuestion,
  name: string | null,
  season?: number,
): Promise<QuestionPlayerMatch[]> {
  const query = compactName(name ?? "");
  const { rows } = await client.query(
    `WITH candidates AS (
    SELECT p.id,p.name,p.position,p.season,coalesce(t.payload->>'abbreviation',p.team_id) AS team,
      regexp_replace(lower(strip_accents(p.name)),'[^a-z0-9]','','g') AS name_compact,
      try_cast(p.payload->>'games' AS INTEGER) AS games
    FROM ${ANALYTICS}.players p LEFT JOIN ${STAGE}.teams t ON p.team_id=t.id AND p.season=t.season
    WHERE ($1::INTEGER IS NULL OR p.season=$1) AND ($3::VARCHAR IS NULL OR p.position=$3) AND ($4::VARCHAR IS NULL OR upper(t.payload->>'abbreviation')=$4)
  ), matched AS (SELECT *,CASE WHEN name_compact=$2 THEN 0 ELSE 1 END AS match_quality FROM candidates WHERE $2='' OR contains(name_compact,$2)), unique_players AS (
    SELECT * FROM matched QUALIFY row_number() OVER(PARTITION BY id ORDER BY season DESC,match_quality)=1
  ) SELECT id,name,position,season,team FROM unique_players WHERE match_quality=(SELECT min(match_quality) FROM unique_players)
    ORDER BY season DESC,games DESC NULLS LAST,name,id LIMIT 12`,
    [season ?? null, query, parsed.position ?? null, parsed.team ?? null],
  );
  return rows.map((row) => ({
    playerId: String(row.id),
    name: String(row.name),
    position: String(row.position ?? "UNK"),
    season: Number(row.season),
    team: row.team == null ? null : String(row.team),
  }));
}

export function createNflQuestionStore(
  options: { environment?: Environment; clientFactory?: ClientFactory } = {},
) {
  const operation = createConnection(options);
  return async function answer(
    question: string,
    requestedSeason?: number,
  ): Promise<NflQuestionResult> {
    const parsed = parseNflQuestion(question, requestedSeason);
    return operation((client, database) => {
      if (database !== "my_db") throw new NflError("INVALID_DATABASE");
      return atomic(client, async () => {
        const names =
          parsed.playerNames ?? (parsed.playerName ? [parsed.playerName] : []);
        const matches: QuestionPlayerMatch[] = [];
        let ambiguous = false;
        for (const name of names.length
          ? names
          : parsed.discovery
            ? [null]
            : []) {
          let found = await findPlayers(
            client,
            parsed,
            name,
            parsed.explicitSeason || (!name && parsed.discovery)
              ? parsed.season
              : undefined,
          );
          // Selected app season narrows ambiguous surnames, without hiding retired players.
          if (
            !parsed.explicitSeason &&
            parsed.season !== undefined &&
            found.length > 1
          ) {
            const current = found.filter(
              (player) => player.season === parsed.season,
            );
            if (current.length) found = current;
          }
          if (!parsed.discovery && found.length > 1) {
            const category = metricFor(parsed).category;
            const positions =
              category === "passing" ||
              category === "ngs_passing" ||
              category === "pfr_passing"
                ? ["QB"]
                : category === "kicking"
                  ? ["K", "PK"]
                  : category === "punting"
                    ? ["P"]
                    : [];
            if (positions.length)
              found = found.filter((player) =>
                positions.includes(player.position),
              );
          }
          if (!parsed.discovery && found.length !== 1) ambiguous = true;
          for (const player of found)
            if (!matches.some((match) => match.playerId === player.playerId))
              matches.push(player);
        }
        if (parsed.discovery || ambiguous)
          return {
            kind: "players",
            title: ambiguous ? "Choose a player" : "Player matches",
            season:
              parsed.season ??
              matches[0]?.season ??
              new Date().getUTCFullYear(),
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
          matches.every((player) => player.position === "QB")
        ) {
          parsed.metric = {
            key: "interceptions",
            label: "Interceptions thrown",
          };
        } else if (
          parsed.ambiguousInterceptions &&
          matches.some((player) => player.position === "QB")
        ) {
          throw new NflQuestionError(
            "AMBIGUOUS_STATISTIC",
            "Specify interceptions thrown or defensive interceptions when comparing different positions.",
          );
        }
        const metric = metricFor(parsed);
        let season = parsed.season;
        if (
          !parsed.explicitSeason &&
          (season === undefined || matches.length)
        ) {
          const source =
            metric.source === "enrichment"
              ? `SELECT e.player_id,e.season FROM ${ANALYTICS}.player_enrichment e,json_each(e.metrics) j WHERE (j.value->>'key')='${metric.observedKey}' AND isfinite(try_cast(j.value->>'value' AS DOUBLE))`
              : `SELECT player_id,season FROM ${ANALYTICS}.player_metrics WHERE season_type=${parsed.seasonType === "POST" ? 3 : 2} AND category='${metric.category}' AND key='${metric.observedKey}' AND value IS NOT NULL`;
          const latest = await client.query(
            `SELECT max(season) AS season,count(*) FILTER(WHERE season=$${matches.length + 1}::INTEGER) AS requested_available FROM (SELECT season FROM (${source}) observations WHERE ${matches.length ? matches.map((_, i) => `player_id=$${i + 1}`).join(" OR ") : "TRUE"} GROUP BY season HAVING count(DISTINCT player_id)>=${parsed.career ? 1 : Math.max(1, matches.length)})`,
            [
              ...matches.map((match) => match.playerId),
              parsed.career ? null : (parsed.season ?? null),
            ],
          );
          season =
            !parsed.career &&
            parsed.season !== undefined &&
            Number(latest.rows[0]?.requested_available) > 0
              ? parsed.season
              : Number(latest.rows[0]?.season);
        }
        if (season === undefined || !Number.isInteger(season) || season < 1920)
          throw new NflQuestionError(
            "NO_DATA",
            "No season has this statistic yet. Try another statistic or choose a year.",
          );
        const plan = nflQuestionPlan(
          parsed,
          season,
          matches.map((match) => match.playerId),
        );
        const { rows: resultRows } = await client.query(plan.sql, plan.params);
        const provenance = (
          await client.query(
            `SELECT sources FROM ${ANALYTICS}.season_catalog WHERE season=$1 LIMIT 1`,
            [season],
          )
        ).rows[0]?.sources;
        const sources =
          typeof provenance === "string"
            ? JSON.parse(provenance)
            : (provenance ?? []);
        const rows = resultRows.map((row) => ({
          playerId: String(row.id),
          name: String(row.name),
          team:
            parsed.team ?? (row.team_id == null ? null : String(row.team_id)),
          position: String(row.position ?? "UNK"),
          season: Number(row.season ?? season),
          value: Number(row.value),
          rank: Number(row.rank),
        }));
        const scope = parsed.career
          ? "Recorded career"
          : `${season} ${parsed.seasonType === "POST" ? "postseason" : "regular season"}`;
        const label = metric.label + (parsed.perGame ? " per game" : "");
        const qualification =
          metric.denominator && !names.length
            ? ` Minimum ${metric.minimumSamples} ${metric.denominator === "receptions" ? "receptions" : "attempts"}.`
            : "";
        const fallback =
          !parsed.career &&
          parsed.season !== undefined &&
          parsed.season !== season
            ? `No matching observation in ${parsed.season}; showing the latest matching season, ${season}. `
            : "";
        return {
          kind: "statistics",
          title: `${names.length ? rows.map((row) => row.name).join(" vs ") || names.join(" vs ") : parsed.team ? `${parsed.team} leaders` : "Leaders"} · ${label}`,
          season,
          metric: { key: metric.key, label },
          rows,
          sources,
          scope,
          explanation: rows.length
            ? `${fallback}${scope}${parsed.position ? ` · ${parsed.position}` : ""}${parsed.team ? ` · ${parsed.team} production only` : ""}. ${metric.source === "enrichment" ? "Season observations; rates are not added across games." : parsed.perGame ? "Totals divided by recorded appearances, including games without a recorded value for this statistic." : parsed.career ? "Totals across available seasons; historical coverage can be incomplete." : "Season totals from recorded games."} ${names.length ? "" : `Up to ${parsed.limit ?? 10} players, ${parsed.direction === "asc" ? "lowest" : "highest"} first; ties share a rank.`}${qualification} Missing values are excluded.`.trim()
            : `No matching ${label.toLowerCase()} data for ${season}. Try another season or statistic. Missing data is not zero.`,
        };
      });
    });
  };
}
