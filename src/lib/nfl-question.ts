/** A deliberately bounded question grammar. User text never becomes SQL. */
import {
  atomic,
  createConnection,
  type ClientFactory,
  type Environment,
} from "./motherduck";
import { ANALYTICS, STAGE } from "./football/sql";
import { NflError, validateNflSeason } from "./nflread";
import type { NflQuestionResult } from "./nfl-question-types";
import type { NflSource } from "./nfl-types";

const METRICS = {
  "passing yards": { key: "passingYards", label: "Passing yards" },
  "passing touchdowns": { key: "passingTds", label: "Passing touchdowns" },
  "rushing yards": { key: "rushingYards", label: "Rushing yards" },
  "rushing touchdowns": { key: "rushingTds", label: "Rushing touchdowns" },
  "receiving yards": { key: "receivingYards", label: "Receiving yards" },
  "receiving touchdowns": {
    key: "receivingTds",
    label: "Receiving touchdowns",
  },
} as const;
type MetricName = keyof typeof METRICS;
export class NflQuestionError extends NflError {
  constructor(
    code = "UNSUPPORTED_QUESTION",
    message = "Ask for passing, rushing, or receiving yards or touchdowns in one regular season, for a player or the leaders.",
  ) {
    super(code, 400);
    this.message = message;
  }
}
export interface ParsedNflQuestion {
  metric: (typeof METRICS)[MetricName];
  season?: number;
  playerName: string | null;
}
const normalize = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

export function parseNflQuestion(
  question: string,
  season?: number,
): ParsedNflQuestion {
  if (typeof question !== "string" || question.length > 200 || !question.trim())
    throw new NflQuestionError();
  if (season !== undefined) validateNflSeason(season);
  let text = normalize(question)
    .replace(/\?$/, "")
    .replace(/\btds?\b/g, "touchdowns");
  // Reject qualifiers rather than silently answering a different statistical question.
  if (
    /\b(career|all time|all-time|playoffs?|postseason|preseason|per|average|averaged|since|before|after|between|against|versus|vs|home|away|week|weeks|game|games|last|this|over|under|and|or|combined|total)\b/.test(
      text,
    )
  )
    throw new NflQuestionError();
  const years = text.match(/\b\d{4}\b/g) ?? [];
  if (years.length > 1) throw new NflQuestionError();
  if (years.length) {
    season = validateNflSeason(Number(years[0]));
    // A year is accepted only as the complete trailing season clause.
    const suffix = /(?: in(?: the)?| for(?: the)?)? (\d{4})(?: season)?$/;
    if (!suffix.test(text)) throw new NflQuestionError();
    text = text.replace(suffix, "");
  }
  text = text.replace(/ regular[- ]season\b/g, "").trim();
  const metricNames = Object.keys(METRICS).filter((name) =>
    text.includes(name),
  ) as MetricName[];
  if (metricNames.length !== 1) throw new NflQuestionError();
  const metricName = metricNames[0];
  const metric = METRICS[metricName];
  // Fully anchored patterns ensure unrecognized restrictions are never discarded.
  const leaders = new RegExp(
    `^(?:${metricName} leaders|(?:most|top) ${metricName}|who (?:had|has)(?: the)? most ${metricName}|who led(?: the nfl)? in ${metricName})$`,
  );
  if (leaders.test(text)) return { metric, season, playerName: null };
  const patterns = [
    new RegExp(`^(.+?)(?:'s)? ${metricName}$`),
    new RegExp(`^${metricName} (?:for|by) (.+)$`),
    new RegExp(`^how many ${metricName} did (.+?) (?:have|record)$`),
  ];
  const name = patterns
    .map((pattern) => text.match(pattern)?.[1])
    .find(Boolean);
  if (!name || !/^[a-z][a-z.'-]*(?: [a-z][a-z.'-]*){1,4}$/.test(name))
    throw new NflQuestionError();
  return { metric, season, playerName: name };
}

export function nflQuestionPlan(parsed: ParsedNflQuestion, season: number) {
  // Only a parser-owned allowlist can select the JSON key, including when this
  // helper is called directly by other server code.
  const metric = Object.values(METRICS).find(
    (value) => value.key === parsed.metric.key,
  );
  if (!metric) throw new NflQuestionError();
  return {
    sql: `WITH scored AS (
      SELECT p.id,p.name,coalesce(t.payload->>'abbreviation',t.payload->>'name',p.team_id) AS team_id,
        p.position,p.name_key,try_cast(p.payload->>'${metric.key}' AS DOUBLE) AS value
      FROM ${ANALYTICS}.players p LEFT JOIN ${STAGE}.teams t ON p.season=t.season AND p.team_id=t.id WHERE p.season=$1
    ), ranked AS (
      SELECT *,rank() OVER (ORDER BY value DESC) AS rank FROM scored WHERE value IS NOT NULL
    ) SELECT id,name,team_id,position,value,rank FROM ranked
      WHERE ($2::VARCHAR IS NULL OR name_key=$2)
      ORDER BY value DESC,name,id LIMIT 10`,
    params: [season, parsed.playerName],
  };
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
    const result = await operation((client, database) => {
      if (database !== "my_db") throw new NflError("INVALID_DATABASE");
      return atomic(client, async () => {
        const latest =
          parsed.season === undefined
            ? (
                await client.query(
                  `SELECT max(season) AS season FROM ${ANALYTICS}.players WHERE try_cast(payload->>'${parsed.metric.key}' AS DOUBLE) IS NOT NULL`,
                )
              ).rows[0]?.season
            : parsed.season;
        const season = latest == null ? null : Number(latest);
        if (season === null) return null;
        const plan = nflQuestionPlan(parsed, season);
        const { rows } = await client.query(plan.sql, plan.params);
        const provenance = (
          await client.query(
            `SELECT profile->'sources' AS sources FROM ${STAGE}.games WHERE season=$1 ORDER BY observed_at DESC,id LIMIT 1`,
            [season],
          )
        ).rows[0]?.sources;
        return {
          season,
          rows,
          sources: (typeof provenance === "string"
            ? JSON.parse(provenance)
            : (provenance ?? [])) as NflSource[],
        };
      });
    });
    if (!result)
      throw new NflQuestionError(
        "NO_DATA",
        "No published season has this statistic yet.",
      );
    if (parsed.playerName && result.rows.length > 1)
      throw new NflQuestionError(
        "AMBIGUOUS_PLAYER",
        "More than one player has that name in this season. Use the player directory to choose a profile.",
      );
    const rows = result.rows.map((row) => ({
      playerId: String(row.id),
      name: String(row.name),
      team: row.team_id == null ? null : String(row.team_id),
      position: String(row.position ?? "UNK"),
      value: Number(row.value),
      rank: Number(row.rank),
    }));
    return {
      title: `${parsed.playerName ? (rows[0]?.name ?? parsed.playerName) : "Leaders"} · ${parsed.metric.label} · ${result.season}`,
      season: result.season,
      metric: parsed.metric,
      rows,
      sources: result.sources,
      explanation: rows.length
        ? `Observed regular-season totals from the published NFLverse warehouse. ${parsed.playerName ? "The player is matched by full name." : "Up to 10 players, highest total first; ties share a rank and are ordered by name and ID."} Missing statistics are excluded; historical coverage can be partial.`
        : `No matching published ${parsed.metric.label.toLowerCase()} data for ${parsed.playerName ?? "players"} in ${result.season}. Missing data is not zero.`,
    };
  };
}
