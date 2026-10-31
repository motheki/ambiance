import Link from "next/link";
import { PageHeading } from "@/components/nfl-shared";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";

export const metadata = { title: "Data sources" };

export default function SourcesPage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeading title="Behind the numbers" eyebrow="NFL / DATA SOURCES" />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>nflverse</h2>
          </CardTitle>
          <CardDescription>
            Public football records, with a traceable source.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
          <p>
            Ambiance imports published NFLverse datasets into its central
            database. The player, team, and game views combine schedules, season
            and weekly rosters, player identities, player and team statistics,
            and play-by-play records where available. Supplementary records can
            add snap counts, advanced statistics, draft information, and combine
            measurements.
          </p>
          <p>
            The import follows the dataset families exposed by{" "}
            <a
              className="underline underline-offset-4"
              href="https://nflreadpy.nflverse.com/"
            >
              nflreadpy
            </a>
            . Ambiance downloads published datasets; it does not scrape the
            original provider websites. Historical coverage varies by dataset.
            Older roster-only seasons can have profiles without game statistics.
            A season appearing in the schedule does not guarantee player
            statistics or scoring plays for every game.
          </p>
          <p>
            Credit: nflverse contributors and the original sources documented in
            each release. Core NFLverse data is distributed under{" "}
            <a
              className="underline underline-offset-4"
              href="https://creativecommons.org/licenses/by/4.0/"
            >
              CC BY 4.0
            </a>
            . Ambiance transforms those records into searchable profiles and
            aggregates. FTN data has separate CC BY-SA terms; raw dataset
            availability does not imply that it is displayed here.
          </p>
          <p>
            Team logos, player images, and trademarks retain their respective
            owners’ rights. Ambiance is independent and is not affiliated with
            the NFL or nflverse.
          </p>
        </CardContent>
        <CardFooter className="flex-wrap gap-5">
          <a
            className="text-sm underline underline-offset-4"
            href="https://github.com/nflverse/nflverse-data"
          >
            Browse source releases ↗
          </a>
          <Link
            className="text-sm underline underline-offset-4"
            href="/methodology"
          >
            How statistics are calculated →
          </Link>
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Freshness and corrections</h2>
          </CardTitle>
          <CardDescription>
            Published data, not a live game feed.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
          <p>
            Updates depend on the upstream release and the latest successful
            import. NFLverse datasets run on different schedules, and game
            statistics can change after a correction. The imported date on a
            profile records when Ambiance retrieved its source; it is not the
            time of the game or a guarantee of upstream freshness.
          </p>
          <a
            className="w-fit underline underline-offset-4"
            href="https://nflreadr.nflverse.com/articles/nflverse_data_schedule.html"
          >
            NFLverse update and availability schedule ↗
          </a>
        </CardContent>
      </Card>
    </div>
  );
}
