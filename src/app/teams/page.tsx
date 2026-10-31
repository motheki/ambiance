import { Suspense } from "react";
import { NflTeams } from "@/components/nfl-teams";
import {
  NflDataBoundary,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading, PageHeading, CoverageNote } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
export const metadata = { title: "Teams" };
export default function TeamsPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="teams-shell">
      <Suspense fallback={<NflLoading title="The teams." />}>
        <NflDataBoundary
          searchParams={searchParams}
          title="Teams"
          kind="teams"
          contentTestId="teams-content"
        >
          {(d) => (
            <div className="flex flex-col gap-6">
              <PageHeading title="The teams." eyebrow="NFL / CLUB DIRECTORY">
                <SeasonPicker
                  pathname="/teams"
                  selected={d.season}
                  seasons={d.seasons}
                />
              </PageHeading>
              <NflTeams teams={d.teams} season={d.season} />
              <CoverageNote coverage={d.coverage} />
            </div>
          )}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
