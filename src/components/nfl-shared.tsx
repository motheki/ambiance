import Link from "next/link";
import type {
  Coverage,
  FootballMetric,
  NflGame,
  NflPlayer,
  NflTeam,
} from "@/lib/nfl-types";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from "@/components/ui/card";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { playerMetrics } from "@/components/nfl-series";
import {
  metricLabel,
  metricCategoryLabel,
} from "@/lib/football/position-metrics";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
  TableCaption,
} from "@/components/ui/table";
import {
  gameDate,
  gameStatus,
  imageUrl,
  number,
  metricNumber,
  playerHref,
  teamName,
  teamHref,
} from "@/components/nfl-ui";

export function SeasonFallback({
  value,
}: {
  value?: { requested: number; selected: number };
}) {
  if (!value) return null;
  return (
    <Alert>
      <AlertTitle>Showing {value.selected}</AlertTitle>
      <AlertDescription>
        No records are available for the requested {value.requested} season.
        This is the latest available season for this profile.
      </AlertDescription>
    </Alert>
  );
}

export function EntityAvatar({
  src,
  name,
  large = false,
}: {
  src?: string | null;
  name: string;
  large?: boolean;
}) {
  return (
    <Avatar className={large ? "size-24 sm:size-32" : "size-10"}>
      <AvatarImage src={imageUrl(src)} alt={name} loading="lazy" />
      <AvatarFallback>
        {name
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((p) => p[0])
          .join("")}
      </AvatarFallback>
    </Avatar>
  );
}
export function NoData({
  title = "No data available",
  detail = "This information has not been imported yet.",
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{detail}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
export function CoverageNote({ coverage = [] }: { coverage?: Coverage[] }) {
  const complete =
    coverage.length > 0 && coverage.every((c) => c.status === "complete");
  return (
    <p className="text-xs text-muted-foreground">
      {complete
        ? "Schedule import complete. Box scores and plays may be incomplete."
        : "Partial coverage. Available records only."}{" "}
      A dash means unavailable, not zero.
    </p>
  );
}
export function PageHeading({
  title,
  eyebrow = "NFL / THE NUMBERS",
  children,
}: {
  title: string;
  eyebrow?: string;
  children?: React.ReactNode;
}) {
  return (
    <header className="flex flex-col gap-4 py-6 sm:py-10">
      <p className="text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">
        {eyebrow}
      </p>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">
          {title}
        </h1>
        {children}
      </div>
    </header>
  );
}
export function NflLoading({ title = "NFL explorer" }: { title?: string }) {
  return (
    <section
      data-testid="nfl-loading"
      aria-label={`Loading ${title}`}
      className="flex flex-col gap-6"
    >
      <PageHeading title={title} />
      <p role="status" className="text-sm text-muted-foreground">
        Loading statistics…
      </p>
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
        <Skeleton className="h-32" />
      </div>
      <Skeleton aria-hidden="true" className="h-72 w-full" />
    </section>
  );
}
export function Metrics({
  metrics,
  title = "Season metrics",
  description,
}: {
  metrics: FootballMetric[];
  title?: string;
  description?: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {metrics.length ? (
          <dl className="grid grid-cols-2 gap-x-6 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
            {metrics.map((m, i) => (
              <div
                key={`${m.category}-${m.key}-${i}`}
                className="flex flex-col gap-2"
              >
                <dt className="text-xs text-muted-foreground">
                  {m.category
                    ? `${metricLabel(m)} · ${metricCategoryLabel(m.category)}`
                    : metricLabel(m)}
                </dt>
                <dd className="text-2xl font-semibold tabular-nums">
                  {m.key === "draftYear" && m.value !== null
                    ? String(m.value)
                    : metricNumber(m.value, m.displayValue)}
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <NoData title="Metrics unavailable" />
        )}
      </CardContent>
    </Card>
  );
}
export function PlayerTable({
  players,
  season,
  teams = [],
  caption = "Available player statistics · Regular season",
}: {
  players: NflPlayer[];
  season: number;
  teams?: NflTeam[];
  caption?: string;
}) {
  const teamById = new Map(teams.map((team) => [team.id, team]));
  return (
    <Table>
      <TableCaption>{caption}</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Player</TableHead>
          <TableHead>Team</TableHead>
          <TableHead>Pos</TableHead>
          <TableHead className="text-right">GP</TableHead>
          <TableHead>Season production</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {players.map((p) => {
          const production = playerMetrics(p)
            .filter((metric) => metric.key !== "games")
            .slice(0, 2);
          return (
            <TableRow key={p.id}>
              <TableCell>
                <Link
                  href={playerHref(p.id, season)}
                  className="flex w-fit items-center gap-3 font-medium hover:underline"
                >
                  <EntityAvatar name={p.name} src={p.headshot} />
                  {p.name}
                </Link>
              </TableCell>
              <TableCell>
                {p.team ? (
                  <Link
                    className="hover:underline"
                    href={teamHref(p.team, season)}
                  >
                    {teamById.get(p.team)?.abbreviation ??
                      teamById.get(p.team)?.name ??
                      `Team ${p.team}`}
                  </Link>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell>
                <Badge variant="secondary">{p.position || "—"}</Badge>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {number(p.games)}
              </TableCell>
              <TableCell>
                {production.length ? (
                  <dl className="flex flex-wrap gap-x-5 gap-y-1">
                    {production.map((metric) => (
                      <div className="flex gap-2" key={metric.key}>
                        <dt className="text-muted-foreground">
                          {metric.label}
                        </dt>
                        <dd className="tabular-nums">{number(metric.value)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <Link
                    className="text-muted-foreground hover:underline"
                    href={playerHref(p.id, season)}
                  >
                    View position statistics
                  </Link>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
export function Schedule({
  games,
  teams = [],
  title = "Schedule & results",
}: {
  games: NflGame[];
  teams?: NflTeam[];
  title?: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>All times and dates shown in UTC.</CardDescription>
      </CardHeader>
      <CardContent>
        {!games.length ? (
          <NoData title="No games available" />
        ) : (
          <Table>
            <TableCaption>Imported games only</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Week</TableHead>
                <TableHead>Matchup</TableHead>
                <TableHead>Score</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {games.map((g) => (
                <TableRow key={g.id}>
                  <TableCell>{gameDate(g.date)}</TableCell>
                  <TableCell>
                    {g.seasonType} · {g.week}
                  </TableCell>
                  <TableCell>
                    <Link
                      className="font-medium hover:underline"
                      href={`/games/${g.id}`}
                    >
                      {teamName(g.awayTeam, teams)} @{" "}
                      {teamName(g.homeTeam, teams)}
                    </Link>
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {number(g.awayScore)} – {number(g.homeScore)}
                  </TableCell>
                  <TableCell>{gameStatus(g)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
