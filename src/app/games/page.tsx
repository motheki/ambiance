import type { Metadata } from "next";
import { Suspense } from "react";
import { NflGames } from "@/components/nfl-games";
import {
  NflDataBoundary,
  NflLoading,
  NflSeasonLinks,
  type NflPageProps,
} from "@/components/nfl-data-boundary";

export const metadata: Metadata = { title: "NFL games" };

export default function GamesPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="games-shell" className="flex flex-col gap-6">
      <NflSeasonLinks pathname="/games" />
      <Suspense fallback={<NflLoading title="NFL games" />}>
        <NflDataBoundary
          searchParams={searchParams}
          title="NFL games"
          contentTestId="games-content"
        >
          {(dataset) => <NflGames dataset={dataset} />}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
