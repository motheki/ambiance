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
              <h2>nflverse and its contributors</h2>
            </CardTitle>
            <CardDescription>Published football records, with traceable origins.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
            <p>
              Convex fetches published NFLverse data directly and stores validated native records.
              Player, team, and game views combine schedules, annual rosters, player identities,
              canonical weekly player and team statistics, and play-by-play where available.
              Advanced statistics, snap counts, draft information, and combine measurements are not
              currently ingested.
            </p>
            <p>
              The import follows the dataset families exposed by{" "}
              <a className="underline underline-offset-4" href="https://nflreadpy.nflverse.com/">
                nflreadpy
              </a>
              . Ambiance downloads published datasets and does not scrape provider websites.
              NFLverse distributes records originating from the NFL and other contributors
              identified in its releases. The source inventory below lists the assets used by the
              currently published seasons.
            </p>
            <p>
              Credit belongs to NFLverse contributors and the original sources documented in each
              release. Core NFLverse data is distributed under{" "}
              <a
                className="underline underline-offset-4"
                href="https://creativecommons.org/licenses/by/4.0/"
              >
                CC BY 4.0
              </a>
              . Ambiance transforms these records into searchable profiles, aggregates, and charts.
              Datasets with separate or unverified license terms are not fetched by this pipeline.
            </p>
            <p>
              Team logos, player images, and trademarks retain their respective owners’ rights.
              Images may be delivered through Next.js image optimization. Ambiance is independent
              and is not affiliated with the NFL or NFLverse.
            </p>
          </CardContent>
          <CardFooter>
            <a
              className="inline-flex min-h-11 items-center gap-2 text-sm underline underline-offset-4"
              href="https://github.com/nflverse/nflverse-data"
            >
              Browse source releases <ArrowUpRight aria-hidden="true" className="size-4" />
            </a>
          </CardFooter>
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
              Daily refreshes publish only after validation. The latest successful import can lag an
              upstream update, and statistics can change following corrections. An import timestamp
              records retrieval, not the time of a game or an assurance that every source is
              current.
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
