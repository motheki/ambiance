/** Box scores for finished games that the release files do not hold yet.
 *
 * The player and team box score files are rebuilt once a week, the schedule
 * every day: a Friday night game has a final score the next morning and no box
 * score until the following Sunday. Both files are flattened ESPN game
 * summaries, so the summary of such a game converts to the same rows, with the
 * same game, team and athlete ids, and the weekly file replaces them when it
 * arrives.
 *
 * Pure: no I/O and no clock. A value that is missing or malformed stays
 * missing; the model decides what a row means exactly as it does for a row
 * from the files. */
type Row = Record<string, unknown>;
type Json = Record<string, unknown>;

/** A file that has not caught up within this long is not going to: the game
 * is one ESPN holds no box score for. */
export const LIVE_BOX_DAYS = 10;
/** Most summaries one refresh reads: more than a full Division I weekend. */
export const LIVE_BOX_GAMES = 150;
const DAY_MS = 86_400_000;
const DIVISION_ONE = new Set(["fbs", "fcs"]);

const object = (value: unknown): Json | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string | null =>
  typeof value === "number"
    ? String(value)
    : typeof value === "string" && value.trim()
      ? value.trim()
      : null;
const id = (value: unknown): string | null => {
  const raw = typeof value === "bigint" ? String(value) : text(value);
  return raw && /^\d{1,12}$/.test(raw) ? raw : null;
};
const points = (value: unknown) =>
  (typeof value === "number" && Number.isFinite(value)) ||
  typeof value === "bigint" ||
  (typeof value === "string" && /^\d+$/.test(value.trim()));

export type PendingBox = { gameId: string; homeId: string; awayId: string };

/** Completed Division I games of the last `LIVE_BOX_DAYS` days that no box
 * score file covers, newest first. `covered` holds the game ids the files
 * already describe; those are never read from a summary. */
export function pendingBoxes(
  schedule: readonly Row[],
  covered: ReadonlySet<string>,
  now: Date,
): PendingBox[] {
  const pending: (PendingBox & { kickoff: number })[] = [];
  const seen = new Set<string>();
  for (const row of schedule) {
    if (row.completed !== true || !points(row.home_points) || !points(row.away_points)) continue;
    const gameId = id(row.game_id);
    const homeId = id(row.home_id);
    const awayId = id(row.away_id);
    if (!gameId || !homeId || !awayId || covered.has(gameId) || seen.has(gameId)) continue;
    if (
      !["home_division", "away_division"].some((side) =>
        DIVISION_ONE.has(text(row[side])?.toLowerCase() ?? ""),
      )
    )
      continue;
    const start =
      row.start_date instanceof Date ? row.start_date.toISOString() : text(row.start_date);
    const kickoff = Date.parse(start ?? "");
    if (!(kickoff <= now.getTime()) || now.getTime() - kickoff > LIVE_BOX_DAYS * DAY_MS) continue;
    seen.add(gameId);
    pending.push({ gameId, homeId, awayId, kickoff });
  }
  return pending
    .sort((a, b) => b.kickoff - a.kickoff || a.gameId.localeCompare(b.gameId))
    .slice(0, LIVE_BOX_GAMES)
    .map(({ gameId, homeId, awayId }) => ({ gameId, homeId, awayId }));
}

export type SummaryBox = {
  /** One row per athlete per category, as in the player box score file. */
  players: Row[];
  /** One row per team, as in the team box score file. */
  teams: Row[];
};

/** One ESPN game summary → the rows the box score files would hold for it, or
 * null when it has no box score. A summary that names any team other than the
 * game's two is another game's and is refused whole. */
export function summaryBox(summary: unknown, game: PendingBox): SummaryBox | null {
  const box = object(object(summary)?.boxscore);
  const sides = new Set([game.homeId, game.awayId]);
  const players: Row[] = [];
  for (const rawSide of array(box?.players)) {
    const side = object(rawSide);
    const teamId = id(object(side?.team)?.id);
    if (!side || !teamId || !sides.has(teamId)) return null;
    for (const rawCategory of array(side.statistics)) {
      const category = object(rawCategory);
      const name = text(category?.name);
      if (!category || !name) continue;
      const keys = array(category.keys).map(text);
      for (const rawLine of array(category.athletes)) {
        const line = object(rawLine);
        const athlete = object(line?.athlete);
        // The "Team" line (a team sack, a bad snap) carries a negative id: the
        // model skips it, as it does in the file.
        const athleteId = text(athlete?.id);
        if (!line || !athlete || !athleteId) continue;
        const stats = array(line.stats);
        const row: Row = {
          game_id: game.gameId,
          team_id: teamId,
          athlete_id: athleteId,
          athlete_name: text(athlete.displayName),
          category: name,
        };
        keys.forEach((key, index) => {
          if (key && !Object.hasOwn(row, key)) row[key] = text(stats[index]);
        });
        players.push(row);
      }
    }
  }
  const teams: Row[] = [];
  for (const rawSide of array(box?.teams)) {
    const side = object(rawSide);
    const teamId = id(object(side?.team)?.id);
    if (!side || !teamId || !sides.has(teamId)) return null;
    const row: Row = { game_id: game.gameId, team_id: teamId };
    let observed = 0;
    for (const rawStat of array(side.statistics)) {
      const stat = object(rawStat);
      const name = text(stat?.name);
      const value = text(stat?.displayValue);
      if (!name || value === null || Object.hasOwn(row, name)) continue;
      row[name] = value;
      observed++;
    }
    if (observed) teams.push(row);
  }
  return players.length || teams.length ? { players, teams } : null;
}

/** Rows → the column arrays `aggregatePlayerBox` reads. */
export function toColumns(rows: readonly Row[]): Record<string, unknown[]> {
  const columns: Record<string, unknown[]> = {};
  rows.forEach((row, index) => {
    for (const [name, value] of Object.entries(row))
      (columns[name] ??= new Array(rows.length).fill(null))[index] = value;
  });
  return columns;
}
