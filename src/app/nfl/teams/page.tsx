import { DataReveal } from "@/components/page-transition";
import { NflTeams } from "@/components/nfl-teams";
import { NflDataBoundary, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";
import { SeasonPicker } from "@/components/season-picker";
export const metadata = { title: "NFL teams" };
export default function TeamsPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="teams-shell">
      <DataReveal fallback={<NflLoading title="Teams" />}>
        <NflDataBoundary
          searchParams={searchParams}
          title="Teams"
          kind="teams"
          contentTestId="teams-content"
        >
          {(d) => (
            <div className="flex flex-col gap-5">
              <PageHeader
                title="Teams"
                meta={<span>{d.season} season</span>}
                actions={
                  <SeasonPicker pathname="/nfl/teams" selected={d.season} seasons={d.seasons} />
                }
              />
              <NflTeams teams={d.teams} season={d.season} />
            </div>
          )}
        </NflDataBoundary>
      </DataReveal>
    </div>
  );
}
