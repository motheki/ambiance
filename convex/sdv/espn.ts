"use node";
import { createHash } from "node:crypto";
import { NoDataError } from "sportsdataverse";
import type { SeasonInput, SourceRow } from "../nflverse/model";
import type { Retention } from "../compact";
import { franchisesIn, inFranchiseEra } from "../../src/lib/football/franchises";
import { mapLimit, sdv, withSdv } from "./client";
import {
  boxScoreRows,
  historicalSchedule,
  historicalTeamRows,
  linkRosterAthletes,
  overlayScores,
  pendingBoxScores,
  scoreboardDigestInput,
  scoreboardEvents,
  weeklyCoverage,
  type BoxAthlete,
  type EspnEvent,
} from "./espn_rows";

/** Bump when the ESPN conversion changes what a franchise-era season contains. */
export const ESPN_HISTORY_VERSION = "espn-history-1";
/** First season whose ESPN schedule passes integrity checks (one game per club
 * per week, equal game counts) and for which ESPN holds box scores. Its
 * 1970–1992 records contain duplicated and mislabelled games and are not used. */
export const ESPN_RESULTS_FROM = 1993;
const SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard";
const SUMMARY = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/summary";
const TEAMS = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl/seasons";
const LICENSE = "ESPN public API via sportsdataverse (no reuse license stated)";

/** A season spans two calendar years; ESPN's scoreboard lists a whole calendar
 * year per request. The following year may not exist yet for the current season. */
async function seasonEvents(season: number): Promise<EspnEvent[]> {
  const events = new Map<string, EspnEvent>();
  for (const year of [season, season + 1]) {
    let payload: unknown;
    try {
      payload = await sdv.nfl.espnNflScoreboard({ dates: year, limit: 1000 });
    } catch (error) {
      if (year > season && error instanceof NoDataError) continue;
      throw error;
    }
    for (const event of scoreboardEvents(payload, season)) events.set(event.id, event);
  }
  return [...events.values()];
}

/** The part of a source revision that release-asset validators cannot see. */
export async function espnRevision(
  season: number,
  retention: Retention,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<string | undefined> {
  // History is immutable upstream; only a conversion change republishes it.
  if (inFranchiseEra(season)) return ESPN_HISTORY_VERSION;
  if (season !== retention.currentSeason) return undefined;
  const events = await withSdv(fetcher, signal, () => seasonEvents(season));
  return `espn-current-${createHash("sha256")
    .update(scoreboardDigestInput(events))
    .digest("hex")
    .slice(0, 32)}`;
}

/** The season in progress, ahead of the releases: final scores from ESPN's
 * scoreboard, and the box score of every finished game the weekly statistics
 * do not hold yet from its game summary. */
export async function overlayCurrentSeason(
  input: SeasonInput,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
) {
  await withSdv(fetcher, signal, async () => {
    const events = await seasonEvents(input.season);
    const { schedules, filled } = overlayScores(input.schedules, events, input.season);
    input.schedules = schedules;
    input.sources.push({
      name: "ESPN · scoreboard",
      url: `${SCOREBOARD}?dates=${input.season}`,
      retrievedAt: input.retrievedAt,
      rows: filled,
      license: LICENSE,
    });
    await fillBoxScores(input, events, signal);
  });
}

/** ESPN publishes a game's box score as it is played; the release statistics
 * follow hours later. Until they do, a finished game's lines are ESPN's, and
 * the next release replaces them: a game the release covers is never read here.
 * Athletes resolve through the same ESPN id crosswalk as every roster record.
 * A summary that cannot be read, names other teams or holds only one side is a
 * game without a box score for now, never a failed refresh: the scores this
 * refresh carries must not wait on it. */
async function fillBoxScores(input: SeasonInput, events: EspnEvent[], signal?: AbortSignal) {
  const pending = pendingBoxScores(input.schedules, input.playerStats, events, input.season);
  if (!pending.length) return;
  const boxes = await mapLimit(pending, 6, async (game) => {
    try {
      const box = boxScoreRows(
        await sdv.nfl.espnNflSummary({ event_id: game.eventId }),
        game,
        (id) => (id === game.homeId ? game.home : id === game.awayId ? game.away : null),
      );
      return new Set(box.playerStats.map((row) => row.team)).size === 2 ? { game, box } : null;
    } catch (error) {
      signal?.throwIfAborted();
      if (!(error instanceof NoDataError))
        console.warn(`[espn] no box score for ${game.gameId}: ${String(error).slice(0, 120)}`);
      return null;
    }
  });
  const teamCovered = weeklyCoverage(input.teamStats, input.season);
  let rows = 0;
  for (const filled of boxes) {
    if (!filled) continue;
    input.playerStats.push(...filled.box.playerStats);
    rows += filled.box.playerStats.length;
    if (!teamCovered(filled.game)) input.teamStats.push(...filled.box.teamStats);
  }
  // Listed only when it supplied something, so a season the releases cover
  // completely describes the same sources it always did.
  if (rows)
    input.sources.push({
      name: "ESPN · box scores",
      url: SUMMARY,
      retrievedAt: input.retrievedAt,
      rows,
      license: LICENSE,
    });
}

/** 1970–1998: season team identity comes from ESPN. From 1993, so do schedules,
 * results and box scores. Rosters stay NFLverse's, with ESPN athlete ids
 * attached where one season's evidence identifies the same person. */
export async function fillFranchiseEra(
  input: SeasonInput,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
) {
  const season = input.season;
  if (!inFranchiseEra(season)) throw new Error("ESPN_SEASON_OUTSIDE_FRANCHISE_ERA");
  await withSdv(fetcher, signal, async () => {
    const teams = await mapLimit(franchisesIn(season), 6, ([id]) =>
      sdv.nfl.espnNflSeasonTeam({ season, team_id: id }),
    );
    input.teams = historicalTeamRows(teams, season);
    input.sources = input.sources.filter((source) => !source.url.includes("/teams/"));
    input.sources.push({
      name: "ESPN · season teams",
      url: `${TEAMS}/${season}/teams`,
      retrievedAt: input.retrievedAt,
      rows: input.teams.length,
      license: LICENSE,
    });
    if (season < ESPN_RESULTS_FROM) return;
    const schedule = historicalSchedule(await seasonEvents(season), season);
    if (!schedule.games.length) throw new Error(`ESPN_SCHEDULE_EMPTY:${season}`);
    // The all-seasons NFLverse schedule supplies ESPN aliases for other years
    // only; this season's games are ESPN's.
    input.schedules = [
      ...input.schedules.filter((row) => Number(row.season) !== season),
      ...schedule.rows,
    ];
    input.sources.push({
      name: "ESPN · schedule and results",
      url: `${SCOREBOARD}?dates=${season}`,
      retrievedAt: input.retrievedAt,
      rows: schedule.rows.length,
      license: LICENSE,
    });
    const boxes = await mapLimit(schedule.games, 8, async (game) => {
      try {
        return boxScoreRows(await sdv.nfl.espnNflSummary({ event_id: game.eventId }), game);
      } catch (error) {
        // A game ESPN has no summary for keeps its result and has no box score.
        if (error instanceof NoDataError) return null;
        throw error;
      }
    });
    const playerStats: SourceRow[] = [];
    const teamStats: SourceRow[] = [];
    const athletes: BoxAthlete[] = [];
    for (const box of boxes) {
      if (!box) continue;
      playerStats.push(...box.playerStats);
      teamStats.push(...box.teamStats);
      athletes.push(...box.athletes);
    }
    const linked = linkRosterAthletes(input.rosters, input.players, athletes, season);
    input.rosters = linked.rosters;
    input.playerStats = playerStats;
    input.teamStats = teamStats;
    input.sources.push({
      name: "ESPN · box scores",
      url: SUMMARY,
      retrievedAt: input.retrievedAt,
      rows: playerStats.length,
      license: LICENSE,
    });
  });
}
