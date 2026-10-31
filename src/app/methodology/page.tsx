import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  NflDataBoundary,
  NflHeading,
  NflLoading,
  NflSeasonLinks,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = { title: "NFL statistics methodology" };

export default function MethodologyPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="methodology-shell" className="flex flex-col gap-8">
      <div>
        <NflHeading title="How the numbers work." />
        <p className="max-w-3xl leading-relaxed text-muted-foreground">
          These are observed statistics, not scouting grades or predictions.
          Understand the population, the missing values, and the clock behind
          each snapshot.
        </p>
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Production percentile, exactly</h2>
            </CardTitle>
            <CardDescription>
              A within-position comparison of cumulative regular-season
              production.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ol className="flex list-decimal flex-col gap-3 pl-5 leading-relaxed">
              <li>
                Eligible players are QB, RB, WR, or TE, with at least three
                stat-recorded regular-season games and a non-null, finite
                fantasy-points total.
              </li>
              <li>
                The score is NFLverse’s standard (non-PPR){" "}
                <code>fantasy_points</code> season total—not points per game and
                not PPR points.
              </li>
              <li>
                Within the selected season and exact position, rank eligible
                players by score in ascending order, starting at 1. Ties receive
                the mean of their occupied ranks (midrank).
              </li>
              <li>
                Calculate <code>100 × (midrank − 1) / (N − 1)</code>, rounded to
                one decimal place. Equivalently, the implementation uses{" "}
                <code>Math.round(1000 * (midrank - 1) / (N - 1)) / 10</code>.
              </li>
            </ol>
            <p className="leading-relaxed">
              <code>N</code> is every eligible player at that exact position in
              the published season—not just the current search, team, or UI
              filter. For scores 10, 20, 20, and 40, the midranks are 1, 2.5,
              2.5, and 4, giving percentiles 0, 50, 50, and 100.
            </p>
            <p className="leading-relaxed">
              If <code>N &lt; 2</code>, the player has fewer than three recorded
              regular-season games, the required statistics are unavailable, or
              the position is outside QB/RB/WR/TE, the rating is null (—), not
              zero. Positions without a rating are not graded as worse players.
            </p>
          </CardContent>
          <CardFooter>
            <p>
              This is not the official NFL passer rating, a cross-position
              grade, an ability measure, or an efficiency metric. Cumulative
              production favors availability.
            </p>
          </CardFooter>
        </Card>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Totals, identities, and missing data</h2>
              </CardTitle>
              <CardDescription>
                One public player per source identity and selected season.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <p className="leading-relaxed">
                Player statistics, games recorded, fantasy points, and ratings
                use regular-season totals only. Source totals already span teams
                for traded players; they are not summed again. A displayed team
                comes from the selected season’s roster, or the statistics
                source when that roster is missing—not today’s team from a
                global directory.
              </p>
              <p className="leading-relaxed">
                Roster duplicates prefer the latest week, then active status,
                then team as a deterministic tie-break. GSIS identity is used
                when available, with source smart/esb identifiers as roster
                fallbacks. The global directory fills biography; it does not
                replace historical team or status. Unattributed null-ID
                statistics buckets are excluded from player profiles.
              </p>
              <p className="leading-relaxed">
                Null means unavailable, not zero. A dash (—) marks missing
                statistics or biographical details. Recorded zero values remain
                zero. Roster coverage and games recorded can differ from a full
                roster or a team’s schedule; three recorded games is a minimum
                for rating, not a guarantee of a reliable sample.
              </p>
            </CardContent>
            <CardFooter>
              <p>
                No missing statistic, player, or season is replaced with
                invented data.
              </p>
            </CardFooter>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Games are a different population</h2>
              </CardTitle>
              <CardDescription>
                Schedules and scores are not restricted to the rating
                population.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <p className="leading-relaxed">
                Games retain the source’s season type. The schedule can include
                postseason games; those games do not enter regular-season player
                totals or production percentiles. Use the games page’s
                season-type filter to distinguish them.
              </p>
              <p className="leading-relaxed">
                Team W–L–T summaries count games with both scores present across
                all included season types, so they are not official
                regular-season standings. A player profile’s latest team results
                are team games, not proof of that player’s participation or
                individual game logs.
              </p>
              <p className="leading-relaxed">
                A missing score does not establish that a game is upcoming,
                live, canceled, or finished. Dates and scores are shown as
                published; this is not a live score feed.
              </p>
            </CardContent>
            <CardFooter>
              <Link href="/games" className="underline underline-offset-4">
                Explore games by season type
              </Link>
            </CardFooter>
          </Card>
        </div>
      </div>
      <section
        aria-labelledby="refresh-title"
        className="flex max-w-3xl flex-col gap-4"
      >
        <h2
          id="refresh-title"
          className="text-2xl font-semibold tracking-tight"
        >
          Refresh and “as of”
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          The scheduled refresh runs daily at 10:00 UTC. A schedule is not a
          promise that upstream data changed or that an import succeeded. The
          displayed “as of” time is the published snapshot’s timestamp, not the
          time you opened this page. Source retrieval timestamps are importer
          observation times, not upstream last-modified times. If a refresh
          fails, an older published snapshot may remain visible with its
          original timestamp.
        </p>
      </section>
      <NflSeasonLinks pathname="/methodology" />
      <Suspense fallback={<NflLoading />}>
        <NflDataBoundary
          searchParams={searchParams}
          contentTestId="methodology-content"
        >
          {(dataset) => (
            <Card>
              <CardHeader>
                <CardTitle>
                  <h2>Current {dataset.season} snapshot</h2>
                </CardTitle>
                <CardDescription>
                  Actual publication metadata for the selected season.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <p data-testid="nfl-as-of">
                  As of{" "}
                  <time dateTime={dataset.updatedAt}>{dataset.updatedAt}</time>{" "}
                  (UTC) · {dataset.players.length.toLocaleString("en-US")}{" "}
                  players ·{" "}
                  {dataset.players
                    .filter((player) => player.rating !== null)
                    .length.toLocaleString("en-US")}{" "}
                  with a production percentile.
                </p>
              </CardContent>
              <CardFooter>
                <Link
                  href={`/sources?season=${dataset.season}`}
                  className="underline underline-offset-4"
                >
                  Inspect source URLs, licenses, timestamps, and row counts
                </Link>
              </CardFooter>
            </Card>
          )}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
