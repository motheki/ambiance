import { PageTransition, DataReveal } from "@/components/page-transition";
import { NflGames } from "@/components/nfl-games";
import {
  NflDataBoundary,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading, PageHeading } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
export const metadata = { title: "Games" };
export default function GamesPage({ searchParams }: NflPageProps) {
  return (
    <PageTransition>
      <div data-testid="games-shell">
        <DataReveal fallback={<NflLoading title="Game day." />}>
          <NflDataBoundary
            searchParams={searchParams}
            title="Games"
            contentTestId="games-content"
          >
            {(d) => (
              <div className="flex flex-col gap-6">
                <PageHeading
                  title="Game day."
                  eyebrow="NFL / SCHEDULE & RESULTS"
                >
                  <SeasonPicker
                    pathname="/games"
                    selected={d.season}
                    seasons={d.seasons}
                  />
                </PageHeading>
                <NflGames
                  key={d.season}
                  games={d.games}
                  teams={d.teams}
                  asOfDate={new Date().toISOString().slice(0, 10)}
                />
              </div>
            )}
          </NflDataBoundary>
        </DataReveal>
      </div>
    </PageTransition>
  );
}
