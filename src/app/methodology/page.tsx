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

export const metadata = { title: "Methodology" };

export default function MethodologyPage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <PageHeading
        title="Read the numbers clearly"
        eyebrow="NFL / METHODOLOGY"
      />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>What an answer includes</h2>
          </CardTitle>
          <CardDescription>
            Every result has a season, a metric, and a defined scope.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
          <p>
            Stat questions search imported regular-season player totals. You can
            ask for passing, rushing, or receiving leaders, or a named player’s
            statistic. The answer shows the interpreted metric and season so you
            can check that they match your question. Questions outside the
            supported patterns return guidance instead of an estimated answer.
          </p>
          <p>
            Player season and career totals sum available regular-season game
            records. Preseason and postseason appearances remain separate in
            game logs. Career totals describe the imported seasons; they are not
            a guarantee of a player’s complete career.
          </p>
          <p>
            A dash means a statistic is unavailable. An observed zero is shown
            as zero. Charts preserve missing observations as gaps, and rates are
            not added together across games. Passer rating, when present, is
            calculated from observed completions, attempts, passing yards,
            touchdowns, and interceptions.
          </p>
          <p>
            Profiles emphasize statistics relevant to the player’s position.
            Advanced season statistics, draft information, and combine
            measurements retain their own labels and are not added into career
            totals. Displayed numbers are rounded to at most two decimal places;
            the underlying observations retain their source precision.
          </p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Coverage is specific to the record</h2>
          </CardTitle>
          <CardDescription>
            Schedules, box scores, and play-by-play can cover different years.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm leading-relaxed">
          <p>
            A completed schedule import does not establish complete box-score or
            play-by-play coverage. Team records use completed games; scheduled
            games do not count as wins, losses, or ties. Rosters reflect the
            available season records and can include players who changed teams.
          </p>
          <p>
            Season labels follow the NFL season, including postseason games
            played in the following calendar year. Dates and times are shown in
            UTC. Historical franchise names and source identifiers can differ
            from their current names.
          </p>
          <p>
            Historical rosters can establish a player or team profile even when
            game records are unavailable. Source identifiers and exact identity
            matches connect records across datasets; ambiguous matches remain
            unresolved. Older records without an official source identifier use
            a local identifier. If a requested season is unavailable, the
            profile clearly identifies the available season it shows instead.
          </p>
          <p>
            Corrections appear after a successful refresh. Comparisons against
            the same source are consistency checks, not independent
            verification.
          </p>
        </CardContent>
        <CardFooter>
          <Link
            className="text-sm underline underline-offset-4"
            href="/sources"
          >
            View sources and attribution →
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
