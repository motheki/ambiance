import { DataReveal } from "@/components/page-transition";
import { getFootballToday, getNflDirectory } from "@/lib/nfl-server";
import { NflUnavailable, readSeason, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading, NoData } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SeasonPicker } from "@/components/season-picker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  getNflLeaders,
  latestResults,
  NflLeaderList,
  nextGames,
  ScoreTiles,
} from "@/components/nfl-snapshot";
import { IntentLink as Link } from "@/components/intent-link";
import { nflHref } from "@/components/nfl-ui";

export const metadata = { title: "NFL" };

async function Overview({ searchParams }: NflPageProps) {
  const season = await readSeason(searchParams);
  let directory;
  let leaders;
  let today;
  try {
    [directory, leaders, today] = await Promise.all([
      getNflDirectory(season, "games"),
      getNflLeaders(season),
      getFootballToday(),
    ]);
  } catch {
    return <NflUnavailable title="NFL" />;
  }
  if (!directory)
    return (
      <>
        <PageHeader title="NFL" />
        <NoData title="No season data available" detail="Try another season." />
      </>
    );
  const results = latestResults(directory.games, today);
  const upcoming = nextGames(directory.games, today);
  const shown = results.games.length ? results : upcoming;
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title="NFL"
        meta={<span>{directory.season} season</span>}
        actions={
          <SeasonPicker pathname="/nfl" selected={directory.season} seasons={directory.seasons} />
        }
      />
      <Section
        id="results"
        title={results.games.length ? "Latest results" : "Up next"}
        description={shown.label ?? undefined}
        actions={
          <Link
            href={nflHref("games", directory.season)}
            transitionTypes={["nav-lateral"]}
            className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline"
          >
            All games
          </Link>
        }
      >
        {shown.games.length ? (
          <ScoreTiles games={shown.games} teams={directory.teams} />
        ) : (
          <NoData title="No games this week" detail="The schedule has no games to show yet." />
        )}
      </Section>
      <Section
        id="leaders"
        title="Leaders"
        description="Regular season"
        actions={
          <Link
            href={nflHref("leaders", directory.season)}
            transitionTypes={["nav-lateral"]}
            className="inline-flex min-h-11 items-center text-sm font-medium underline-offset-4 hover:underline"
          >
            All leaders
          </Link>
        }
      >
        <div className="grid gap-4 md:grid-cols-3">
          {leaders.map((category) => (
            <Card key={category.key} size="sm">
              <CardHeader>
                <CardTitle>
                  <h3>{category.label}</h3>
                </CardTitle>
              </CardHeader>
              <CardContent>
                {category.rows.length ? (
                  <NflLeaderList
                    category={category}
                    teams={directory.teams}
                    season={directory.season}
                  />
                ) : (
                  <NoData title="No statistics yet" />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </Section>
    </div>
  );
}

export default function NflOverviewPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="nfl-overview-shell">
      <DataReveal fallback={<NflLoading title="NFL overview" />}>
        <Overview searchParams={searchParams} />
      </DataReveal>
    </div>
  );
}
