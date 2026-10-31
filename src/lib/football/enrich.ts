import type { FootballMetric } from "../nfl-types";
import { CORE, SourceUnavailable, type EspnClient } from "./espn";
import { categorizedMetrics } from "./parse";
export interface SeasonStats {
  playerId: string;
  metrics: FootballMetric[];
  url: string;
  retrievedAt: string;
}
/** At most two athlete-season documents per batch; references inside documents are never followed. */
export async function collectSeasonStats(
  client: EspnClient,
  season: number,
  seasonType: number,
  playerIds: string[],
): Promise<SeasonStats[]> {
  const rows: SeasonStats[] = [];
  for (const playerId of [...new Set(playerIds)].slice(0, 2)) {
    const url = `${CORE}/seasons/${season}/types/${seasonType}/athletes/${playerId}/statistics`;
    let metrics: FootballMetric[] = [];
    try {
      metrics = categorizedMetrics(await client.get(url));
    } catch (error) {
      if (!(error instanceof SourceUnavailable) || error.sourceStatus !== 404)
        throw error;
    }
    rows.push({
      playerId,
      metrics,
      url,
      retrievedAt: new Date().toISOString(),
    });
  }
  return rows;
}
