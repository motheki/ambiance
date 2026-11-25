import { ArrowUpRight } from "lucide-react";
import { PageHeading } from "@/components/nfl-shared";
import { PageTransition, DataReveal } from "@/components/page-transition";
import { SourceNotes } from "@/components/nfl-sources";
import { getDataSources } from "@/lib/nfl-server";
import { connection } from "next/server";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const COVERAGE = [
  ["1920–1969", "NFLverse", "Source codes only", "—", "—", "—"],
  ["1970–1992", "NFLverse", "ESPN season names", "— (ESPN records unreliable)", "—", "—"],
  [
    "1993–1998",
    "NFLverse + ESPN ids",
    "ESPN season names",
    "ESPN · about 92% of results",
    "ESPN · about 92% of games",
    "—",
  ],
  [
    "1999–present",
    "NFLverse",
    "NFLverse",
    "NFLverse · ESPN finals for the current season",
    "NFLverse",
    "NFLverse",
  ],
] as const;

export const metadata = { title: "Data sources" };

async function SourceInventory() {
  await connection();
  let inventory;
  try {
    inventory = await getDataSources();
  } catch {
    return (
      <p className="text-sm text-muted-foreground">Import dates are temporarily unavailable.</p>
    );
  }
  return <SourceNotes sources={inventory.sources} />;
}

export default function SourcesPage() {
  return (
    <PageTransition>
      <div className="mx-auto flex max-w-4xl flex-col gap-6">
        <PageHeading title="Data sources" eyebrow="NFL / BEHIND THE NUMBERS" />
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>sportsdataverse, ESPN, and nflverse</h2>
            </CardTitle>
            <CardDescription>Published football records, with traceable origins.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
            <p>
              Every record is acquired through{" "}
              <a
                className="underline underline-offset-4"
                href="https://github.com/sportsdataverse/sportsdataverse-js"
              >
                sportsdataverse
              </a>
              , an open-source client for ESPN’s public football API and for the NFLverse release
              datasets. Convex runs it on a schedule, validates what it returns, and stores native
              records. Player, team, and game views combine schedules, annual rosters, player
              identities, weekly player and team statistics, and play-by-play where available.
              Advanced statistics, snap counts, draft information, and combine measurements are not
              currently ingested.
            </p>
            <p>
              ESPN supplies what the release data does not: each season’s team names and colors from
              1970, every schedule, result, and box score it holds for 1993 through 1998, and final
              scores of the current season ahead of the nightly releases. NFLverse supplies rosters
              and player identities from 1920 and schedules, weekly statistics, and play-by-play
              from 1999. Its weekly statistics and schedule files have no sportsdataverse loader
              yet, so those two are read from the same NFLverse releases directly. The source
              inventory below lists the assets used by the currently published seasons.
            </p>
            <p>
              Credit belongs to the sportsdataverse and NFLverse contributors and the original
              sources documented in each release. Core NFLverse data is distributed under{" "}
              <a
                className="underline underline-offset-4"
                href="https://creativecommons.org/licenses/by/4.0/"
              >
                CC BY 4.0
              </a>
              . ESPN publishes no reuse license for its API; its records are shown as factual
              statistics with attribution. Ambiance transforms these records into searchable
              profiles, aggregates, and charts.
            </p>
            <p>
              Team logos, player images, and trademarks retain their respective owners’ rights.
              Images may be delivered through Next.js image optimization. Ambiance is independent
              and is not affiliated with the NFL, ESPN, sportsdataverse, or NFLverse.
            </p>
          </CardContent>
          <CardFooter className="flex flex-wrap gap-x-6">
            <a
              className="inline-flex min-h-11 items-center gap-2 text-sm underline underline-offset-4"
              href="https://js.sportsdataverse.org/"
            >
              sportsdataverse documentation <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
            <a
              className="inline-flex min-h-11 items-center gap-2 text-sm underline underline-offset-4"
              href="https://github.com/nflverse/nflverse-data"
            >
              NFLverse releases <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          </CardFooter>
        </Card>
        <Card id="coverage">
          <CardHeader>
            <CardTitle>
              <h2>Coverage by era</h2>
            </CardTitle>
            <CardDescription>
              What each source holds, and what neither does. A dash is a gap, not a zero.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
            <Table>
              <TableCaption>NFL coverage by season range and source</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead>Seasons</TableHead>
                  <TableHead>Rosters</TableHead>
                  <TableHead>Teams</TableHead>
                  <TableHead>Schedules and results</TableHead>
                  <TableHead>Box scores</TableHead>
                  <TableHead>Play-by-play</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {COVERAGE.map((row) => (
                  <TableRow key={row[0]}>
                    {row.map((cell, index) => (
                      <TableCell
                        key={index}
                        className={index ? "whitespace-normal" : "font-medium"}
                      >
                        {cell}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p>
              ESPN lists games back to 1970, but its records before 1993 fail integrity checks:
              clubs appear twice in one week, seasons hold more games than were played, and results
              are attached to the wrong matchup. Those seasons are not published as games. From 1993
              the schedules are consistent; ESPN stores about seventeen results a season as a
              scoreless final, which are shown as unrecorded rather than as ties. Player statistics
              for 1993 through 1998 therefore cover recorded games only, and each profile says so.
            </p>
            <p>
              An ESPN box score names athletes by ESPN id. NFLverse’s own crosswalk links most of
              them to a player. For the rest, a link is made only when the same season and franchise
              hold exactly one roster entry and one athlete with the identical name. Anyone still
              unmatched keeps a separate ESPN identity rather than being merged by a guess.
            </p>
          </CardContent>
        </Card>
        <Card id="methodology">
          <CardHeader>
            <CardTitle>
              <h2>How to read the statistics</h2>
            </CardTitle>
            <CardDescription>
              Every result has a season, a metric, and a defined scope.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
            <p>
              Questions show their interpreted statistic and season. Player season and career totals
              sum available regular-season observations; preseason and postseason remain separate.
              Team records count completed games only, and traded-player team totals include only
              appearances for that team.
            </p>
            <p>
              A dash means a value is unavailable. Observed zeroes remain zeroes. Rates are not
              added across games, and advanced season metrics are not silently combined with career
              totals. Numbers are displayed to at most two decimal places while stored observations
              retain their precision.
            </p>
            <p>
              Profiles emphasize position-relevant statistics. Percentages and per-attempt rates use
              their underlying counts, not averages of season rates. Career questions require a
              player name; season leaderboards remain available. Unsupported source metrics stay
              unavailable rather than being estimated.
            </p>
            <p>
              Source-native identifiers and exact identity matches connect records. Ambiguous
              matches remain unresolved. Historical roster entries can establish a player or team
              profile even without a box score. Local identifiers distinguish older entries that
              lack a provider identifier.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>Coverage, freshness, and corrections</h2>
            </CardTitle>
            <CardDescription>Published data, not a live game feed.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
            <p>
              Historical coverage varies by dataset. A season in the roster or schedule does not
              guarantee complete player statistics or play-by-play for every game. Career totals
              describe available seasons, not a guarantee of a complete career.
            </p>
            <p>
              Season labels follow the NFL season, including playoffs played in the following
              calendar year. Dates and times are shown in UTC. Upcoming fixtures, completed games,
              and past fixtures awaiting results are kept separate.
            </p>
            <p>
              The current season is checked hourly and published only after validation, when a
              release or a final score has changed. Box scores for a finished game follow with the
              next NFLverse release. The latest successful import can lag an upstream update, and
              statistics can change following corrections. An import timestamp records retrieval,
              not the time of a game or an assurance that every source is current.
            </p>
            <a
              className="inline-flex min-h-11 w-fit items-center gap-2 underline underline-offset-4"
              href="https://nflreadr.nflverse.com/articles/nflverse_data_schedule.html"
            >
              NFLverse availability schedule <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          </CardContent>
        </Card>
        <DataReveal fallback={<Skeleton className="h-48" aria-label="Loading source inventory" />}>
          <SourceInventory />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
