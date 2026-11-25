/** Read-only source gap report. Compares what ESPN (through sportsdataverse)
 * holds for a season against the integrity checks ingestion applies, beside the
 * seasons NFLverse publishes. Talks to public APIs only: no Convex deployment,
 * no credentials, no writes. Importing this module performs no I/O. */
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import sdv from "sportsdataverse";
import { historicalSchedule, scoreboardEvents, type EspnEvent } from "../../convex/sdv/espn_rows";
import { FRANCHISE_ERA } from "../../src/lib/football/franchises";

export const HELP = `Usage: data:gaps [--from <year>] [--to <year>]
Prints one JSON line per season from ${FRANCHISE_ERA.from} to ${FRANCHISE_ERA.to} (the seasons ESPN lists games for
and NFLverse publishes no schedule): regular-season and postseason games ESPN lists,
results it actually records (a 0–0 final is a missing result), and whether the season
passes the schedule integrity checks ingestion requires before publishing any game.
NFLverse floors, for reference: rosters 1920, schedules / weekly statistics / play-by-play 1999.`;

export type SeasonGap = {
  season: number;
  listed: { regular: number; postseason: number };
  recorded: { regular: number; postseason: number };
  /** Clubs ESPN shows playing twice inside one Tuesday-to-Monday week. */
  doubleBooked: number;
  usable: boolean;
  reason: string | null;
};

const DAY = 86_400_000;
const window = (day: string) => Math.floor((Date.parse(`${day}T00:00:00Z`) / DAY - 5) / 7);
export function seasonGap(season: number, events: EspnEvent[]): SeasonGap {
  const regular = events.filter((event) => event.type === 2);
  const postseason = events.filter((event) => event.type === 3);
  const slots = new Map<string, number>();
  for (const event of regular)
    for (const id of [event.home.id, event.away.id]) {
      const slot = `${window(event.day)}/${id}`;
      slots.set(slot, (slots.get(slot) ?? 0) + 1);
    }
  let reason: string | null = null;
  try {
    if (!historicalSchedule(events, season).games.length) reason = "ESPN_SCHEDULE_EMPTY";
  } catch (error) {
    reason = error instanceof Error ? error.message : "ESPN_SCHEDULE_REJECTED";
  }
  return {
    season,
    listed: { regular: regular.length, postseason: postseason.length },
    recorded: {
      regular: regular.filter((event) => event.completed).length,
      postseason: postseason.filter((event) => event.completed).length,
    },
    doubleBooked: [...slots.values()].filter((count) => count > 1).length,
    usable: reason === null,
    reason,
  };
}

export async function main(
  args = process.argv.slice(2),
  emit: (line: string) => void = console.log,
) {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      from: { type: "string" },
      to: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) return emit(HELP);
  const from = Number(values.from ?? FRANCHISE_ERA.from);
  const to = Number(values.to ?? FRANCHISE_ERA.to);
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < FRANCHISE_ERA.from ||
    to > FRANCHISE_ERA.to ||
    from > to
  )
    throw new Error(`Seasons must be within ${FRANCHISE_ERA.from}–${FRANCHISE_ERA.to}`);
  const boards = new Map<number, unknown>();
  const board = async (year: number) => {
    if (!boards.has(year))
      boards.set(year, await sdv.nfl.espnNflScoreboard({ dates: year, limit: 1000 }));
    return boards.get(year);
  };
  for (let season = from; season <= to; season++) {
    const events = new Map<string, EspnEvent>();
    for (const year of [season, season + 1])
      for (const event of scoreboardEvents(await board(year), season)) events.set(event.id, event);
    emit(JSON.stringify(seasonGap(season, [...events.values()])));
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "GAP_REPORT_FAILED");
    process.exitCode = 1;
  });
