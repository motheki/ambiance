import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { BettingLine } from "@/lib/insights-server";
import { MISSING } from "@/lib/format";

export type InsightSide = { abbreviation: string; score: number | null };

const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
const american = (value: number | null) => (value === null ? MISSING : signed(value));

/** A home-side spread written for the favorite: "KC -4.5", or "PK". */
function spreadText(spread: number | null, home: string, away: string) {
  if (spread === null) return MISSING;
  if (spread === 0) return "PK";
  return spread < 0 ? `${home} ${spread}` : `${away} -${spread}`;
}

/** A line and where it opened. The open is only worth a second line if it moved. */
type Quote = { now: string; open: string | null };

function quote(now: string, open: string, moved: boolean): Quote {
  return { now, open: moved && open !== MISSING ? open : null };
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

/** Pre-game lines, one column per sportsbook, and how the game finished against them. */
export function BettingLines({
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
  // Markets run down the side and books across the top, so one book fits a
  // phone without scrolling and no value ever breaks in the middle.
  const markets: { label: string; quote: (line: BettingLine) => Quote }[] = [
    {
      label: "Spread",
      quote: (line) =>
        quote(
          spreadText(line.spread, h, a),
          spreadText(line.openSpread, h, a),
          line.openSpread !== line.spread,
        ),
    },
    {
      label: "Total",
      quote: (line) =>
        quote(
          line.total === null ? MISSING : `O/U ${line.total}`,
          line.openTotal === null ? MISSING : String(line.openTotal),
          line.openTotal !== line.total,
        ),
    },
    {
      label: `${a} ML`,
      quote: (line) =>
        quote(
          american(line.awayMoneyline),
          american(line.openAwayMoneyline),
          line.openAwayMoneyline !== line.awayMoneyline,
        ),
    },
    {
      label: `${h} ML`,
      quote: (line) =>
        quote(
          american(line.homeMoneyline),
          american(line.openHomeMoneyline),
          line.openHomeMoneyline !== line.homeMoneyline,
        ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Table aria-label="Betting lines by sportsbook">
        <TableHeader>
          <TableRow>
            <TableHead scope="col" className="w-24">
              Market
            </TableHead>
            {lines.map((line) => (
              <TableHead key={line.provider} scope="col">
                {line.provider}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {markets.map((market) => (
            <TableRow key={market.label}>
              <TableHead scope="row" className="h-11 py-1.5">
                {market.label}
              </TableHead>
              {lines.map((line) => {
                const { now, open } = market.quote(line);
                return (
                  <TableCell key={line.provider} className="tabular-nums">
                    <span className="block font-medium">{now}</span>
                    {open && (
                      <span className="block text-xs text-muted-foreground">open {open}</span>
                    )}
                  </TableCell>
                );
              })}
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
