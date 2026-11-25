import { DataReveal } from "@/components/page-transition";
import { getAvailableSeasons } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import { NflUnavailable, readSeason, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading, NoData } from "@/components/nfl-shared";
import { NflQuestion } from "@/components/nfl-question";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { SeasonPicker } from "@/components/season-picker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getNflLeaders, NflLeaderList } from "@/components/nfl-snapshot";

export const metadata = { title: "NFL leaders" };

async function Leaders({ searchParams }: NflPageProps) {
  const requested = await readSeason(searchParams);
  let seasons: number[];
  let season: number | undefined;
  let leaders;
  let teams;
  try {
    seasons = await getAvailableSeasons();
    season = requested ?? seasons[0];
    if (season !== undefined)
      [leaders, teams] = await Promise.all([getNflLeaders(season, 10), getNflTeams(season)]);
  } catch {
    return <NflUnavailable title="Leaders" />;
  }
  if (season === undefined || !leaders || !teams)
    return (
      <NoData title="No seasons available yet" detail="Leaders appear once a season is imported." />
    );
  return (
    <div className="flex flex-col gap-7">
      <PageHeader
        title="Leaders"
        meta={<span>{season} regular season</span>}
        actions={<SeasonPicker pathname="/nfl/leaders" selected={season} seasons={seasons} />}
      />
      <NflQuestion season={season} />
      <Section id="yardage" title="Yardage leaders">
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
                  <NflLeaderList category={category} teams={teams} season={season} />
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

export default function NflLeadersPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="nfl-leaders-shell">
      <DataReveal fallback={<NflLoading title="NFL leaders" />}>
        <Leaders searchParams={searchParams} />
      </DataReveal>
    </div>
  );
}
