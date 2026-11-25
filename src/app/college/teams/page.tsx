import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal } from "@/components/page-transition";
import { CfbNoSeason } from "@/components/cfb-empty";
import {
  CfbLoading,
  CfbProvenance,
  CfbUnavailable,
  param,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { PageHeader } from "@/components/layout/page-header";
import { SeasonPicker } from "@/components/season-picker";
import { ViewSwitch } from "@/components/data/view-switch";
import { ConferenceGrid } from "@/components/college/conference-grid";
import { getCfbSeasons, getCfbTeams } from "@/lib/cfb-server";
import type { CfbConference } from "@/lib/cfb-types";

export const metadata = {
  title: "College teams",
  description: "Every Division I football team by subdivision and conference, in standings order.",
};
const title = "Teams";

const count = (conferences: CfbConference[]) =>
  conferences.reduce((total, conference) => total + conference.teams.length, 0);

async function Content({ searchParams }: CfbPageProps) {
  const [season, query] = await Promise.all([
    readCfbSeason(searchParams, getFootballToday()),
    searchParams,
  ]);
  let directory;
  let seasons: number[] = [];
  try {
    directory = await getCfbTeams(season);
    if (!directory) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!directory)
    return (
      <CfbNoSeason title={title} pathname="/college/teams" seasons={seasons} requested={season} />
    );
  const views = [
    { id: "fbs", name: "FBS", title: "Football Bowl Subdivision", conferences: directory.fbs },
    {
      id: "fcs",
      name: "FCS",
      title: "Football Championship Subdivision",
      conferences: directory.fcs,
    },
  ].filter((view) => view.conferences.length > 0);
  return (
    <div data-testid="cfb-teams-content" className="flex flex-col gap-4">
      <PageHeader
        title={title}
        meta={
          <span>
            {directory.season} season · {count(directory.fbs) + count(directory.fcs)} Division I
            teams
          </span>
        }
        actions={
          <SeasonPicker
            pathname="/college/teams"
            selected={directory.season}
            seasons={directory.seasons}
          />
        }
      />
      <ViewSwitch
        label="Subdivision"
        param="division"
        defaultView={param(query.division) === "fcs" && directory.fcs.length ? "fcs" : "fbs"}
        views={views.map((view) => ({
          id: view.id,
          title: view.title,
          label: (
            <>
              {view.name}
              <span className="text-xs text-muted-foreground tabular-nums">
                {count(view.conferences)}
              </span>
            </>
          ),
          content: <ConferenceGrid conferences={view.conferences} season={directory.season} />,
        }))}
      />
      <CfbProvenance retrievedAt={directory.retrievedAt}>
        Standings order by conference record, then overall record. Conference records exclude
        championship games; overall records include bowls and playoffs. FCS teams have records and
        schedules; rosters and player statistics are imported for FBS programs.
      </CfbProvenance>
    </div>
  );
}

export default function CollegeTeamsPage(props: CfbPageProps) {
  return (
    <div data-testid="cfb-teams-shell">
      <DataReveal fallback={<CfbLoading title="College teams" />}>
        <Content {...props} />
      </DataReveal>
    </div>
  );
}
