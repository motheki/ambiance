import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NflPlayerProfile } from "@/components/nfl-player-profile";
import {
  NflDataBoundary,
  NflLoading,
  type NflPageProps,
} from "@/components/nfl-data-boundary";

export const metadata: Metadata = { title: "NFL player profile" };

type PlayerPageProps = NflPageProps & { params: Promise<{ id: string }> };

export default function PlayerPage({ params, searchParams }: PlayerPageProps) {
  return (
    <div data-testid="player-shell">
      <Suspense fallback={<NflLoading title="NFL player profile" />}>
        <NflDataBoundary
          searchParams={searchParams}
          title="NFL player profile"
          contentTestId="player-content"
        >
          {async (dataset) => {
            const { id } = await params;
            // Exact membership in the selected public snapshot; never a SQL fragment.
            const player = dataset.players.find(
              (candidate) => candidate.id === id,
            );
            if (!player) notFound();
            return <NflPlayerProfile player={player} dataset={dataset} />;
          }}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
