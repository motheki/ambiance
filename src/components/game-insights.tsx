import { Panel } from "@/components/nfl/panel";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { WinProbability } from "@/components/data/win-probability";
import {
  getGameInsights,
  type BettingLine,
  type InsightLeague,
  type WinProbabilityPoint,
} from "@/lib/insights-server";
import { MISSING } from "@/lib/format";

export type InsightSide = { abbreviation: string; score: number | null };
type Props = { league: InsightLeague; id: string; home: InsightSide; away: InsightSide };

const WIN_INFO = "The home team's chance to win after each play, as published by ESPN.";
const BETTING_INFO =
  "Pre-game lines as published by ESPN. Spreads are shown for the favorite; open is the first posted line. For information only.";

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
const american = (value: number | null) => (value === null ? MISSING : signed(value));

/** A home-side spread written for the favorite: "KC -4.5", or "PK". */
function spreadText(spread: number | null, home: string, away: string) {
  if (spread === null) return MISSING;
  if (spread === 0) return "PK";
  return spread < 0 ? `${home} ${spread}` : `${away} -${spread}`;
}

function withOpen(current: string, open: string) {
  return current === open || open === MISSING ? current : `${current} (open ${open})`;
}

/** Against the spread and the total, once the game is final. */
function outcomes(line: BettingLine, home: InsightSide, away: InsightSide) {
  if (home.score === null || away.score === null) return null;
  let spread: string | null = null;
  if (line.spread !== null) {
    const margin = home.score - away.score + line.spread;
    spread =
      margin === 0
        ? "Push"
        : `${margin > 0 ? home.abbreviation : away.abbreviation} covered by ${Math.abs(margin)}`;
  }
  let total: string | null = null;
  if (line.total !== null) {
    const points = home.score + away.score;
    total =
      points === line.total
        ? `Push (${points})`
        : `${points > line.total ? "Over" : "Under"} (${points} points)`;
  }
  return { spread, total };
}

function Lines({
  lines,
  home,
  away,
}: {
  lines: BettingLine[];
  home: InsightSide;
  away: InsightSide;
}) {
  const h = home.abbreviation;
  const a = away.abbreviation;
  return (
    <div className="flex flex-col gap-4">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Book</TableHead>
            <TableHead>Spread</TableHead>
            <TableHead>Total</TableHead>
            <TableHead className="text-right">{a} ML</TableHead>
            <TableHead className="text-right">{h} ML</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lines.map((line) => (
            <TableRow key={line.provider}>
              <TableCell className="font-medium">{line.provider}</TableCell>
              <TableCell className="whitespace-normal tabular-nums">
                {withOpen(spreadText(line.spread, h, a), spreadText(line.openSpread, h, a))}
              </TableCell>
              <TableCell className="whitespace-normal tabular-nums">
                {withOpen(
                  line.total === null ? MISSING : `O/U ${line.total}`,
                  line.openTotal === null ? MISSING : String(line.openTotal),
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {american(line.awayMoneyline)}
                {line.openAwayMoneyline !== null &&
                  line.openAwayMoneyline !== line.awayMoneyline && (
                    <span className="block text-xs text-muted-foreground">
                      open {american(line.openAwayMoneyline)}
                    </span>
                  )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {american(line.homeMoneyline)}
                {line.openHomeMoneyline !== null &&
                  line.openHomeMoneyline !== line.homeMoneyline && (
                    <span className="block text-xs text-muted-foreground">
                      open {american(line.openHomeMoneyline)}
                    </span>
                  )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {(() => {
        const result = outcomes(lines[0], home, away);
        if (!result || (!result.spread && !result.total)) return null;
        return (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            {result.spread && (
              <>
                <dt className="text-muted-foreground">Against the spread</dt>
                <dd>{result.spread}</dd>
              </>
            )}
            {result.total && (
              <>
                <dt className="text-muted-foreground">Total</dt>
                <dd>{result.total}</dd>
              </>
            )}
          </dl>
        );
      })()}
    </div>
  );
}

function Empty({ children }: { children: string }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

function pregame(points: WinProbabilityPoint[], home: string, away: string) {
  const first = points[0];
  if (!first) return null;
  const chance = Math.round(first.home * 100);
  return chance >= 50 ? `Kickoff: ${home} ${chance}%` : `Kickoff: ${away} ${100 - chance}%`;
}

/** Win probability and betting lines for one game. Renders its own empty
 * states, so the section links always have a target. */
export async function GameInsights({ league, id, home, away }: Props) {
  const insights = await getGameInsights(league, id);
  const data = insights?.data ?? null;
  const final = insights?.final ?? false;
  const points = data?.winProbability ?? [];
  const lines = data?.lines ?? [];
  return (
    <>
      <Panel
        id="win-probability"
        title="Win probability"
        meta={points.length ? pregame(points, home.abbreviation, away.abbreviation) : undefined}
        info={WIN_INFO}
        infoLabel="About win probability"
      >
        {points.length > 1 ? (
          <WinProbability points={points} home={home.abbreviation} away={away.abbreviation} />
        ) : (
          <Empty>
            {final ? "No win probability published for this game" : "Win probability after kickoff"}
          </Empty>
        )}
      </Panel>
      <Panel id="betting" title="Betting lines" info={BETTING_INFO} infoLabel="About betting lines">
        {lines.length ? (
          <Lines lines={lines} home={home} away={away} />
        ) : (
          <Empty>No betting lines published for this game</Empty>
        )}
      </Panel>
    </>
  );
}

export function GameInsightsLoading() {
  return (
    <>
      <Panel id="win-probability" title="Win probability">
        <Skeleton className="h-80" aria-label="Loading win probability" />
      </Panel>
      <Panel id="betting" title="Betting lines">
        <Skeleton className="h-24" aria-label="Loading betting lines" />
      </Panel>
    </>
  );
}
