import { IntentLink as Link } from "@/components/intent-link";
import type { Coverage, FootballMetric, NflGame, NflPlayer, NflTeam } from "@/lib/nfl-types";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from "@/components/ui/card";
import { Empty, EmptyHeader, EmptyTitle, EmptyDescription } from "@/components/ui/empty";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { EntityImage, type EntityImageSize } from "@/components/data/entity-image";
import { StatGrid } from "@/components/data/stat-grid";
import { PageHeader } from "@/components/layout/page-header";
import type { Crumb } from "@/components/layout/breadcrumbs";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { formatMetric, formatNumber, formatYear } from "@/lib/format";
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
  gameHref,
  gameStatus,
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

/** Avatar or logo at the shared size scale; `large` is the profile size. */
export function EntityAvatar({
  src,
  name,
  large = false,
  decorative = false,
  size,
}: {
  src?: string | null;
  name: string;
  large?: boolean;
  decorative?: boolean;
  size?: EntityImageSize;
}) {
  return (
    <EntityImage
      src={src}
      name={name}
      decorative={decorative}
      size={size ?? (large ? "xl" : "md")}
      priority={large}
    />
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
  breadcrumbs,
  children,
}: {
  title: string;
  breadcrumbs?: Crumb[];
  children?: React.ReactNode;
}) {
  return <PageHeader title={title} breadcrumbs={breadcrumbs} actions={children} />;
}
/** Text-free loading state; the title is announced, not shown. */
export function NflLoading({
  title = "NFL statistics",
  embedded = false,
}: {
  title?: string;
  embedded?: boolean;
}) {
  return (
    <div data-testid="nfl-loading">
      <PageSkeleton label={`Loading ${title}`} header={!embedded} />
    </div>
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
          <StatGrid
            columns={compact ? 2 : "auto"}
            items={metrics.map((m, i) => ({
              key: `${m.category}-${m.key}-${i}`,
              // "regular" restates the card's scope; other categories disambiguate labels.
              label:
                m.category && m.category !== "regular"
                  ? `${metricLabel(m)} · ${metricCategoryLabel(m.category)}`
                  : metricLabel(m),
              value:
                m.key === "draftYear" && m.value !== null ? formatYear(m.value) : formatMetric(m),
            }))}
          />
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
          <TableHead numeric>
            <abbr title="Games played">GP</abbr>
          </TableHead>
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
                  className="flex min-h-11 w-fit items-center gap-2.5 font-medium hover:underline"
                >
                  <EntityAvatar decorative name={p.name} src={p.headshot} size="sm" />
                  {p.name}
                </Link>
              </TableCell>
              <TableCell>
                {p.team ? (
                  <Link
                    className="inline-flex min-h-11 items-center hover:underline"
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
              <TableCell numeric>{formatNumber(p.games)}</TableCell>
              <TableCell>
                {production.length ? (
                  <dl className="flex gap-x-5">
                    {production.map((metric) => (
                      <div className="flex gap-1.5" key={metric.key}>
                        <dt className="order-2 text-muted-foreground">{metric.label}</dt>
                        <dd className="order-1 font-medium tabular-nums">{formatMetric(metric)}</dd>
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
        <CardDescription>Dates in UTC</CardDescription>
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
                    <TableHead numeric>Score</TableHead>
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
                          href={gameHref(g.id)}
                          transitionTypes={["nav-forward"]}
                        >
                          {teamName(g.awayTeam, teams)} @ {teamName(g.homeTeam, teams)}
                        </Link>
                      </TableCell>
                      <TableCell numeric>
                        {formatNumber(g.awayScore)}–{formatNumber(g.homeScore)}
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
