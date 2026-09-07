import Link from "next/link";
import type { Board } from "@/lib/board-types";
import { InfoIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { fmt } from "./board-primitives";

const sections = [
  {
    number: "01",
    title: "Start with the right league.",
    body: "Full PPR redraft, one quarterback, snake draft. Four points per passing TD; −2 per interception or fumble lost; 0.04 per passing yard; 0.1 per rushing or receiving yard; six per rushing or receiving TD. No yardage bonuses, superflex, keepers, dynasty, IDP, auctions, or TE premium.",
  },
  {
    number: "02",
    title: "Value the points that are hard to replace.",
    body: "Planning points use ESPN full-season projections, scaled to up to 14 games for running backs and 15 for quarterbacks, receivers, and tight ends. This is a general planning assumption, not an individual injury forecast. Replacement is the next player after filling all league starting slots and FLEX demand. Unavailable or conflicting projections fall back to consensus; missing values are never presented as zero.",
  },
  {
    number: "03",
    title: "Use history as a signal, not an anchor.",
    body: "Historical PPR per game is weighted 60% last season, 30% the prior season, and 10% the oldest, excluding missing seasons. Recent progression and opportunity differences can move a player by at most three score slots. This adjustment is halved after team or staff changes. Rookies retain current projections and consensus. A coaching change alone earns no bonus points.",
  },
  {
    number: "04",
    title: "Build a lineup, not a list of names.",
    body: "Recommendations prioritize eligible available players and penalize surplus positions by two rounds while starters remain open. They reserve remaining slots for required starters. Kicker and defense wait for final slots; IR, PUP, DNR, and suspended stashes generally wait until round 10 unless an explicit editorial minimum overrides that preference. These are draft preferences, not return dates. Manual Mine picks can override recommendations.",
  },
  {
    number: "05",
    title: "Keep uncertainty visible.",
    body: "Tiers remain FantasyPros consensus tiers. Expert rank standard deviation measures disagreement, not an outcome probability. Market order is not actual average draft position, and a market edge does not promise a player will reach your next pick. Current availability flags and editorial rules capture developments without repeatedly penalizing historical injuries.",
  },
  {
    number: "06",
    title: "Make changes deliberately.",
    body: "Set your slot for snake-pick tracking. Mark every league pick Taken and your own picks Mine. Only explicit actions save to MotherDuck; revision checks reject stale writes from another tab. Updates are checked every four seconds and on focus, not over a WebSocket. Published snapshots and old drafts are retained, never silently rebound or overwritten. Export a version-1 JSON backup to move devices. Snapshot-bound Convex backups reject a mismatch and need a separately reviewed conversion or migration, not an automatic restore.",
  },
];
export function Methodology() {
  return (
    <Card>
      <CardHeader className="gap-3">
        <CardTitle>
          <h2>The ranking equation</h2>
        </CardTitle>
        <CardDescription>
          Lower scores draft earlier. K/DST are ordered separately after skill
          positions. Explicit stash floors may move players later.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-8 sm:gap-10">
        <p className="max-w-4xl text-2xl font-medium leading-relaxed tracking-tight sm:text-3xl">
          <span className="text-primary">70%</span> consensus rank{" "}
          <span className="text-muted-foreground">+</span>{" "}
          <span className="text-primary">30%</span> value-above-replacement rank{" "}
          <span className="text-muted-foreground">−</span> historical adjustment
        </p>
        <Separator />
        <div className="grid gap-10 lg:grid-cols-2 lg:gap-x-12">
          {sections.map((section) => (
            <section key={section.number} className="flex flex-col gap-4">
              <Badge variant="outline">/{section.number}</Badge>
              <CardTitle>
                <h2 className="leading-snug">{section.title}</h2>
              </CardTitle>
              <p className="max-w-prose text-sm leading-7 text-muted-foreground">
                {section.body}
              </p>
            </section>
          ))}
        </div>
      </CardContent>
      <Separator />
      <CardFooter>
        <Alert>
          <InfoIcon aria-hidden="true" />
          <AlertDescription className="gap-3">
            <p>
              Change team count or lineup through the board build CLI, then
              publish the rebuilt snapshot to recompute positional scarcity.
            </p>
            <Link
              href="/sources"
              className="text-primary underline underline-offset-4"
            >
              Inspect the current source audit →
            </Link>
          </AlertDescription>
        </Alert>
      </CardFooter>
    </Card>
  );
}
export function BoardAssumptions({ board }: { board: Board }) {
  return (
    <Card className="mt-8" data-testid="methodology-content">
      <CardHeader className="gap-3">
        <CardTitle>
          <h2>Current board assumptions · {board.season}</h2>
        </CardTitle>
        <CardDescription>
          {board.league.teams} teams · {board.league.rounds} rounds ·{" "}
          {board.league.qb} QB / {board.league.rb} RB / {board.league.wr} WR /{" "}
          {board.league.te} TE / {board.league.flex} FLEX · {board.league.bench}{" "}
          bench / {board.league.kicker} K / {board.league.dst} DST
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <h3 className="text-sm font-medium">Replacement baselines</h3>
        <dl className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {Object.entries(board.baselines).map(([pos, b]) => (
            <div key={pos} className="flex flex-col gap-3">
              <dt>
                <Badge variant="secondary">
                  {pos}
                  {b.position_rank}
                </Badge>
              </dt>
              <dd className="flex flex-col gap-2">
                <p className="font-medium">{b.player}</p>
                <p className="text-sm text-muted-foreground">
                  <span className="font-medium tabular-nums text-primary">
                    {fmt(b.points)}
                  </span>{" "}
                  planning points
                </p>
              </dd>
            </div>
          ))}
        </dl>
      </CardContent>
      <Separator />
      <CardFooter>
        <p className="text-sm leading-7 text-muted-foreground">
          Model: {board.model}. Baselines are published snapshot values; this
          page does not recompute rankings.
        </p>
      </CardFooter>
    </Card>
  );
}
