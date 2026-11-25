import { DataReveal } from "@/components/page-transition";
import { NflGames } from "@/components/nfl-games";
import { NflDataBoundary, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";
import { SeasonPicker } from "@/components/season-picker";
import { InfoTip } from "@/components/layout/info-tip";
import { gameDate } from "@/components/nfl-ui";
export const metadata = { title: "NFL games" };

async function Scoreboard({ searchParams }: NflPageProps) {
  const query = await searchParams;
  const week =
    typeof query.week === "string" && /^[A-Z]{3,4}-\d{1,2}$/.test(query.week)
      ? query.week
      : undefined;
  return (
    <NflDataBoundary searchParams={searchParams} title="Games" contentTestId="games-content">
      {(d, asOfDate) => {
        const refreshedAt = d.sources.find(
          (source) => source.name === "nflverse schedules",
        )?.retrievedAt;
        return (
          <div className="flex flex-col gap-4">
            <PageHeader
              title="Games"
              meta={
                <>
                  <span>{d.season} season</span>
                  <InfoTip label="About scores">
                    Updated daily; scores are not live. Dates and kickoff times in UTC.
                    {refreshedAt && <> Last refreshed {gameDate(refreshedAt)}.</>}
                  </InfoTip>
                </>
              }
              actions={
                <SeasonPicker pathname="/nfl/games" selected={d.season} seasons={d.seasons} />
              }
            />
            <NflGames
              key={d.season}
              games={d.games}
              teams={d.teams}
              asOfDate={asOfDate}
              initialWeek={week}
            />
          </div>
        );
      }}
    </NflDataBoundary>
  );
}

export default function GamesPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="games-shell">
      <DataReveal fallback={<NflLoading title="Games" />}>
        <Scoreboard searchParams={searchParams} />
      </DataReveal>
    </div>
  );
}
