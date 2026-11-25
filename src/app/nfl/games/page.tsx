import { DataReveal } from "@/components/page-transition";
import { NflGames } from "@/components/nfl-games";
import { NflDataBoundary, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";
import { SeasonPicker } from "@/components/season-picker";
import { InfoTip } from "@/components/layout/info-tip";
import { gameDate } from "@/components/nfl-ui";
export const metadata = { title: "NFL games" };
export default function GamesPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="games-shell">
      <DataReveal fallback={<NflLoading title="Games" />}>
        <NflDataBoundary searchParams={searchParams} title="Games" contentTestId="games-content">
          {(d, asOfDate) => {
            const refreshedAt = d.sources.find(
              (source) => source.name === "nflverse schedules",
            )?.retrievedAt;
            return (
              <div className="flex flex-col gap-5">
                <PageHeader
                  title="Games"
                  meta={
                    <>
                      <span>{d.season} season · Dates in UTC</span>
                      <InfoTip label="About scores">
                        Updated daily; scores are not live.
                        {refreshedAt && <> Last refreshed {gameDate(refreshedAt)}.</>}
                      </InfoTip>
                    </>
                  }
                  actions={
                    <SeasonPicker pathname="/nfl/games" selected={d.season} seasons={d.seasons} />
                  }
                />
                <NflGames key={d.season} games={d.games} teams={d.teams} asOfDate={asOfDate} />
              </div>
            );
          }}
        </NflDataBoundary>
      </DataReveal>
    </div>
  );
}
