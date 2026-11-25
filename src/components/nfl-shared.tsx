import { IntentLink as Link } from "@/components/intent-link";
import { getImageProps } from "next/image";
import { cn } from "@/lib/utils";
import type { Coverage, FootballMetric, NflGame, NflPlayer, NflTeam } from "@/lib/nfl-types";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { playerMetrics } from "@/components/nfl-series";
import { splitGames } from "@/components/nfl-order";
import { metricLabel, metricCategoryLabel } from "@/lib/football/position-metrics";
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

export function SeasonFallback({ value }: { value?: { requested: number; selected: number } }) {
  if (!value) return null;
  return (
    <Alert>
      <AlertTitle>Showing {value.selected}</AlertTitle>
      <AlertDescription>
        No records are available for the requested {value.requested} season. This is the latest
        available season for this profile.
      </AlertDescription>
    </Alert>
  );
}

export function EntityAvatar({
  src,
  name,
  large = false,
  decorative = false,
}: {
  src?: string | null;
  name: string;
  large?: boolean;
  decorative?: boolean;
}) {
  const url = imageUrl(src);
  const image = url
    ? getImageProps({
        src: url,
        alt: "",
        width: large ? 128 : 40,
        height: large ? 128 : 40,
        sizes: large ? "(min-width: 640px) 128px, 96px" : "40px",
        quality: 75,
        loading: large ? "eager" : "lazy",
      }).props
    : undefined;
  return (
    <Avatar
      className={large ? "size-24 sm:size-32" : "size-10"}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
    >
      {image && (
        <AvatarImage
          {...image}
          keepMounted
          className="data-[loading]:opacity-0 data-[error]:hidden"
        />
      )}
      <AvatarFallback className="absolute inset-0" aria-hidden="true">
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
  const complete = coverage.length > 0 && coverage.every((c) => c.status === "complete");
  return (
    <p className="text-xs text-muted-foreground">
      {complete
        ? "Schedule import complete. Box scores and plays may be incomplete."
        : "Partial coverage. Available records only."}{" "}
      A dash means unavailable, not zero.
    </p>
  );
}
/** Says so when a season's totals rest on fewer games than were played. Silent
 * for seasons with no statistics at all and from 1999, where a game without a
 * box score is one that has not been played or published yet. */
export function BoxScoreCoverage({ coverage = [] }: { coverage?: Coverage[] }) {
  const regular = coverage.find((entry) => entry.seasonType === 2);
  if (
    !regular ||
    regular.season >= 1999 ||
    !regular.importedGames ||
    !regular.gamesWithBoxscore ||
    regular.gamesWithBoxscore >= regular.importedGames
  )
    return null;
  return (
    <Alert>
      <AlertTitle>Partial season statistics</AlertTitle>
      <AlertDescription>
        Box scores are available for {regular.gamesWithBoxscore} of {regular.importedGames}{" "}
        regular-season games in {regular.season}. Totals, games played, and records count recorded
        games only.
      </AlertDescription>
    </Alert>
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
    <header className="flex flex-col gap-3 py-3 sm:py-5">
      <p className="text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">
        {eyebrow}
      </p>
      <div className="flex flex-wrap items-end justify-between gap-6">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
        {children}
      </div>
    </header>
  );
}
export function NflLoading({
  title = "NFL explorer",
  embedded = false,
}: {
  title?: string;
  embedded?: boolean;
}) {
  return (
    <section
      data-testid="nfl-loading"
      aria-label={`Loading ${title}`}
      className="flex flex-col gap-6"
    >
      {embedded ? (
        <h2 className="text-xl font-semibold">{title}</h2>
      ) : (
        <PageHeading title={title} />
      )}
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
  compact = false,
  headingLevel = 2,
}: {
  metrics: FootballMetric[];
  title?: string;
  description?: string;
  compact?: boolean;
  headingLevel?: 2 | 3 | 4 | 5;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3" | "h4" | "h5";
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <Heading>{title}</Heading>
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {metrics.length ? (
          <dl
            className={cn(
              "grid grid-cols-2",
              compact ? "gap-x-4 gap-y-5" : "gap-x-6 gap-y-7 sm:grid-cols-3 lg:grid-cols-4",
            )}
          >
            {metrics.map((m, i) => (
              <div key={`${m.category}-${m.key}-${i}`} className="flex flex-col gap-2">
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
                  transitionTypes={["nav-forward"]}
                  className="flex min-h-11 w-fit items-center gap-3 font-medium hover:underline"
                >
                  <EntityAvatar decorative name={p.name} src={p.headshot} />
                  {p.name}
                </Link>
              </TableCell>
              <TableCell>
                {p.team ? (
                  <Link
                    className="inline-flex min-h-11 items-center px-1 hover:underline"
                    href={teamHref(p.team, season)}
                    transitionTypes={["nav-forward"]}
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
              <TableCell className="text-right tabular-nums">{number(p.games)}</TableCell>
              <TableCell>
                {production.length ? (
                  <dl className="flex flex-wrap gap-x-5 gap-y-1">
                    {production.map((metric) => (
                      <div className="flex gap-2" key={metric.key}>
                        <dt className="text-muted-foreground">{metric.label}</dt>
                        <dd className="tabular-nums">{number(metric.value)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <Link
                    className="inline-flex min-h-11 items-center text-muted-foreground hover:underline"
                    href={playerHref(p.id, season)}
                    transitionTypes={["nav-forward"]}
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
  asOfDate,
}: {
  games: NflGame[];
  teams?: NflTeam[];
  title?: string;
  asOfDate?: string;
}) {
  const { upcoming, previous, unresolved } = splitGames(games, asOfDate);
  const groups = [
    { title: "Upcoming games", games: upcoming },
    { title: "Previous games", games: previous },
    { title: "Awaiting results", games: unresolved },
  ].filter((group) => group.games.length);
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>All times and dates shown in UTC.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {!games.length ? (
          <NoData title="No games available" />
        ) : (
          groups.map((group) => (
            <section key={group.title} className="flex flex-col gap-3" aria-label={group.title}>
              <h3 className="font-medium">{group.title}</h3>
              <Table>
                <TableCaption>
                  {group.title === "Previous games"
                    ? "Most recent results first"
                    : group.title === "Upcoming games"
                      ? "Next scheduled fixtures first"
                      : "Past fixtures without a completed result"}
                </TableCaption>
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
                  {group.games.map((g) => (
                    <TableRow key={g.id}>
                      <TableCell>{gameDate(g.date)}</TableCell>
                      <TableCell>
                        {g.seasonType} · {g.week}
                      </TableCell>
                      <TableCell>
                        <Link
                          className="inline-flex min-h-11 items-center font-medium hover:underline"
                          href={`/games/${g.id}`}
                          transitionTypes={["nav-forward"]}
                        >
                          {teamName(g.awayTeam, teams)} @ {teamName(g.homeTeam, teams)}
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
            </section>
          ))
        )}
      </CardContent>
    </Card>
  );
}
