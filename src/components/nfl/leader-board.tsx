import { RankedList } from "@/components/data/ranked-list";
import type { NflTeam } from "@/lib/nfl-types";
import { formatStat } from "@/lib/format";
import { playerHref } from "@/components/nfl-ui";
import type { NflLeaderBoard } from "@/components/nfl/leaders-source";

export function teamsByAbbreviation(teams: NflTeam[]) {
  return new Map(teams.flatMap((team) => (team.abbreviation ? [[team.abbreviation, team]] : [])));
}

/** One statistic's top players as a short ranked list, team logo for identity. */
export function LeaderBoardCard({
  board,
  season,
  teams,
  limit = 5,
  headingLevel = 3,
}: {
  board: NflLeaderBoard;
  season: number;
  teams: Map<string, NflTeam>;
  limit?: number;
  headingLevel?: 2 | 3;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return (
    <section
      aria-label={`${board.label} leaders`}
      data-slot="card"
      className="flex min-w-0 flex-col gap-1 rounded-xl bg-card px-3 pt-2.5 pb-1 dotted-card"
    >
      <Heading className="text-sm font-semibold">{board.label}</Heading>
      {board.rows.length ? (
        <RankedList
          label={`${board.label} leaders, ${season}`}
          rows={board.rows.slice(0, limit).map((row) => {
            const team = row.team ? teams.get(row.team) : undefined;
            return {
              key: row.playerId,
              rank: row.rank,
              name: row.name,
              href: playerHref(row.playerId, season),
              image: team?.logo ?? null,
              imageKind: "logo" as const,
              detail: [row.team, row.position].filter(Boolean).join(" · "),
              value: formatStat(row.value, board.kind),
            };
          })}
        />
      ) : (
        <p className="py-6 text-center text-sm text-muted-foreground">No qualifying players</p>
      )}
    </section>
  );
}

/**
 * Boards share the row: auto-fit collapses unused tracks, so a tab with three
 * boards spreads them across the page instead of leaving empty columns.
 */
export const BOARD_GRID = "grid grid-cols-[repeat(auto-fit,minmax(min(16rem,100%),1fr))] gap-3";
