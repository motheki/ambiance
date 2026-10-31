import { Suspense } from "react";
import { NflGames } from "@/components/nfl-games";
import {
  NflDataBoundary,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading, PageHeading, CoverageNote } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
export const metadata = { title: "Games" };
export default function GamesPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="games-shell">
      <Suspense fallback={<NflLoading title="Game day." />}>
        <NflDataBoundary
          searchParams={searchParams}
          title="Games"
          contentTestId="games-content"
        >
          {(d) => (
            <div className="flex flex-col gap-6">
              <PageHeading title="Game day." eyebrow="NFL / SCHEDULE & RESULTS">
                <SeasonPicker
                  pathname="/games"
                  selected={d.season}
                  seasons={d.seasons}
                />
              </PageHeading>
              <NflGames key={d.season} games={d.games} teams={d.teams} />
              <CoverageNote coverage={d.coverage} />
            </div>
          )}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
