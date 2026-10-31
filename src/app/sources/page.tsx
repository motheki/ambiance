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

export const metadata: Metadata = { title: "NFL data sources" };

function publicSourceHref(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.href;
  } catch {
    // Never turn malformed source metadata into an executable link.
  }
  return undefined;
}

export default function SourcesPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="sources-shell" className="flex flex-col gap-8">
      <div>
        <NflHeading title="Know your sources." />
        <p className="max-w-3xl leading-relaxed text-muted-foreground">
          Public NFLverse data, with provenance attached to the snapshot you are
          viewing. The source URLs, licenses, observation times, and row counts
          below come from the published dataset—not a sample or a guessed
          download path.
        </p>
      </div>
      <NflSeasonLinks pathname="/sources" />
      <section
        aria-labelledby="source-coverage-title"
        className="flex max-w-3xl flex-col gap-4"
      >
        <h2
          id="source-coverage-title"
          className="text-xl font-semibold tracking-tight"
        >
          What this app publishes
        </h2>
        <p className="leading-relaxed text-muted-foreground">
          The core import covers the player directory, season rosters,
          regular-season player statistics, teams, and schedules. Player and
          team assets are global; roster, statistics, and schedule row counts
          are filtered to the selected season. Counts describe raw rows landed,
          not the number of player profiles. Null-ID statistics buckets remain
          in source counts but never become players; team aliases are
          canonicalized in the public view.
        </p>
        <p className="leading-relaxed text-muted-foreground">
          The TypeScript loaders are a bounded adaptation of public{" "}
          <a
            href="https://github.com/nflverse/nflreadpy"
            className="underline underline-offset-4"
          >
            nflreadpy
          </a>{" "}
          loaders, not full Python/Polars parity. There is no Python runtime,
          Polars API, disk cache, all-seasons expansion, or name-cleaning
          parity. Play-by-play, snap counts, weekly rosters, team statistics,
          and Next Gen Stats have reusable query plans but are not imported or
          published in this app. A source URL alone does not guarantee that an
          asset exists.
        </p>
        <p className="leading-relaxed text-muted-foreground">
          See the{" "}
          <a
            href="https://github.com/nflverse/nflverse-data"
            className="underline underline-offset-4"
          >
            NFLverse data releases
          </a>{" "}
          and{" "}
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            className="underline underline-offset-4"
          >
            CC BY 4.0 license
          </a>
          . Logos and headshots retain third-party rights. This independent app
          is not affiliated with the NFL.
        </p>
      </section>
      <Suspense fallback={<NflLoading />}>
        <NflDataBoundary
          searchParams={searchParams}
          contentTestId="sources-content"
        >
          {(dataset) => (
            <section
              aria-labelledby="snapshot-sources-title"
              className="flex flex-col gap-6"
            >
              <div className="flex flex-col gap-3">
                <h2
                  id="snapshot-sources-title"
                  className="text-2xl font-semibold tracking-tight"
                >
                  {dataset.season} snapshot sources
                </h2>
                <p
                  data-testid="nfl-as-of"
                  className="text-sm text-muted-foreground"
                >
                  Snapshot as of{" "}
                  <time dateTime={dataset.updatedAt}>{dataset.updatedAt}</time>{" "}
                  (UTC). Scheduled refresh: daily at 10:00 UTC; this is not a
                  live feed.
                </p>
                <p className="text-sm text-muted-foreground">
                  {dataset.players.length.toLocaleString("en-US")} public
                  players · {dataset.teams.length.toLocaleString("en-US")} teams
                  · {dataset.games.length.toLocaleString("en-US")} games.
                  Observation times record when the importer retrieved a source,
                  not its upstream last-modified time. A failed refresh does not
                  make an older published snapshot current.
                </p>
              </div>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {dataset.sources.map((source) => {
                  const href = publicSourceHref(source.url);
                  return (
                    <Card
                      key={`${source.name}:${source.url}`}
                      data-testid="nfl-source"
                    >
                      <CardHeader>
                        <CardTitle>
                          <h3>{source.name}</h3>
                        </CardTitle>
                        <CardDescription>
                          Provenance for the published {dataset.season} snapshot
                        </CardDescription>
                      </CardHeader>
                      <CardContent>
                        <dl className="flex flex-col gap-4">
                          <div>
                            <dt className="text-muted-foreground">
                              Source URL
                            </dt>
                            <dd className="mt-1 break-all">
                              {href ? (
                                <a
                                  href={href}
                                  className="underline underline-offset-4"
                                >
                                  {source.url}
                                </a>
                              ) : (
                                "Source link unavailable"
                              )}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">
                              Retrieved at (UTC)
                            </dt>
                            <dd className="mt-1">
                              <time dateTime={source.retrievedAt}>
                                {source.retrievedAt}
                              </time>
                            </dd>
                          </div>
                          <div>
                            <dt className="text-muted-foreground">
                              Raw rows landed
                            </dt>
                            <dd className="mt-1 tabular-nums">
                              {source.rows.toLocaleString("en-US")}
                            </dd>
                          </div>
                        </dl>
                      </CardContent>
                      <CardFooter>
                        <p className="break-words">License: {source.license}</p>
                      </CardFooter>
                    </Card>
                  );
                })}
              </div>
              <Link
                href={`/methodology?season=${dataset.season}`}
                className="text-sm underline underline-offset-4"
              >
                How these sources become statistics and production percentiles
              </Link>
            </section>
          )}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
