import type { Metadata } from "next";
import { Suspense } from "react";
import { NflTeams } from "@/components/nfl-teams";
import {
  NflDataBoundary,
  NflLoading,
  NflSeasonLinks,
  type NflPageProps,
} from "@/components/nfl-data-boundary";

export const metadata: Metadata = { title: "NFL teams" };

export default function TeamsPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="teams-shell" className="flex flex-col gap-6">
      <NflSeasonLinks pathname="/teams" />
      <Suspense fallback={<NflLoading title="NFL teams" />}>
        <NflDataBoundary
          searchParams={searchParams}
          title="NFL teams"
          contentTestId="teams-content"
        >
          {(dataset) => <NflTeams dataset={dataset} />}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
