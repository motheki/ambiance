import { PageTransition, DataReveal } from "@/components/page-transition";
import { NflTeams } from "@/components/nfl-teams";
import {
  NflDataBoundary,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading, PageHeading } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
export const metadata = { title: "Teams" };
export default function TeamsPage({ searchParams }: NflPageProps) {
  return (
    <PageTransition>
      <div data-testid="teams-shell">
        <DataReveal fallback={<NflLoading title="The teams." />}>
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
              </div>
            )}
          </NflDataBoundary>
        </DataReveal>
      </div>
    </PageTransition>
  );
}
