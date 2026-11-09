import { PageTransition, DataReveal } from "@/components/page-transition";
import { NflGames } from "@/components/nfl-games";
import {
  NflDataBoundary,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading, PageHeading } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { gameDate } from "@/components/nfl-ui";
export const metadata = { title: "Scores & schedule" };
export default function GamesPage({ searchParams }: NflPageProps) {
  return (
    <PageTransition>
      <div data-testid="games-shell">
        <DataReveal fallback={<NflLoading title="Scores & schedule" />}>
          <NflDataBoundary
            searchParams={searchParams}
            title="Games"
            contentTestId="games-content"
          >
            {(d) => {
              const refreshedAt = d.sources.find(
                (source) => source.name === "nflverse schedules",
              )?.retrievedAt;
              return (
                <div className="flex flex-col gap-6">
                  <PageHeading title="Scores & schedule" eyebrow="NFL">
                    <SeasonPicker
                      pathname="/games"
                      selected={d.season}
                      seasons={d.seasons}
                    />
                  </PageHeading>
                  <p className="text-sm text-muted-foreground">
                    Updated daily. Scores are not live. Dates shown in UTC.
                    {refreshedAt && (
                      <> Last refreshed {gameDate(refreshedAt)}.</>
                    )}
                  </p>
                  <NflGames
                    key={d.season}
                    games={d.games}
                    teams={d.teams}
                    asOfDate={new Date().toISOString().slice(0, 10)}
                  />
                </div>
              );
            }}
          </NflDataBoundary>
        </DataReveal>
      </div>
    </PageTransition>
  );
}
