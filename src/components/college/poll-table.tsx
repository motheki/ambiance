import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatCount, MISSING } from "@/lib/format";
import { CfbTeamMark } from "@/components/college/team-mark";
import type { CfbPoll } from "@/lib/cfb-types";
import { cn } from "@/lib/utils";

function Movement({ rank, previous }: { rank: number; previous: number | null }) {
  if (previous === null)
    return (
      <abbr title="Not ranked last week" className="text-muted-foreground no-underline">
        NR
      </abbr>
    );
  const change = previous - rank;
  return (
    <span
      title={`Ranked ${previous} last week`}
      className={cn("tabular-nums", change === 0 && "text-muted-foreground")}
    >
      <span className="sr-only">Previous rank {previous}, </span>
      {change > 0 ? `▲${change}` : change < 0 ? `▼${-change}` : "–"}
    </span>
  );
}

/**
 * The AP Top 25 sized for a phone: rank, team, record and points always fit;
 * first-place votes and movement join from the small breakpoint up.
 */
export function PollTable({
  poll,
  season,
  limit,
}: {
  poll: CfbPoll;
  season: number;
  limit?: number;
}) {
  const ranks = limit ? poll.ranks.slice(0, limit) : poll.ranks;
  return (
    <Table
      aria-label={`${poll.name}, ${poll.label}`}
      stickyFirstColumn={false}
      className="table-fixed"
    >
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" numeric className="w-7 pr-2">
            #
          </TableHead>
          <TableHead scope="col">Team</TableHead>
          <TableHead scope="col" numeric className="w-12">
            <abbr title="Record as published with the poll" className="no-underline">
              W-L
            </abbr>
          </TableHead>
          <TableHead scope="col" numeric className="w-14">
            <abbr title="Poll points" className="no-underline">
              PTS
            </abbr>
          </TableHead>
          <TableHead scope="col" numeric className="hidden w-10 sm:table-cell">
            <abbr title="First-place votes" className="no-underline">
              1ST
            </abbr>
          </TableHead>
          <TableHead scope="col" numeric className="hidden w-12 sm:table-cell">
            <abbr title="Change from last week" className="no-underline">
              +/−
            </abbr>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ranks.map((entry) => (
          <TableRow key={`${entry.rank}-${entry.name}`}>
            <TableCell numeric className="h-10 pr-2 font-semibold">
              {entry.rank}
            </TableCell>
            <TableCell className="h-10 max-w-0 overflow-hidden">
              <CfbTeamMark
                team={{ teamId: entry.teamId ?? "", name: entry.name }}
                season={season}
                linked={entry.teamId !== null}
                size="sm"
                className="max-w-full font-medium"
              />
            </TableCell>
            <TableCell numeric className="h-10">
              {entry.record ?? MISSING}
            </TableCell>
            <TableCell numeric className="h-10">
              {formatCount(entry.points)}
            </TableCell>
            <TableCell numeric className="hidden h-10 text-muted-foreground sm:table-cell">
              {entry.firstPlaceVotes ? formatCount(entry.firstPlaceVotes) : MISSING}
            </TableCell>
            <TableCell numeric className="hidden h-10 text-xs sm:table-cell">
              <Movement rank={entry.rank} previous={entry.previousRank} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
