import { getFootballToday } from "@/lib/nfl-server";
import { notFound } from "next/navigation";
import { DataReveal } from "@/components/page-transition";
import { CfbTeamProfile } from "@/components/cfb-team-profile";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { isCfbId } from "@/components/cfb-ui";
import { getCfbRecruiting, getCfbTeam } from "@/lib/cfb-server";
import { teamChartColor } from "@/lib/football/team-colors";
import { TeamRecruiting } from "@/components/college/recruiting";

export const metadata = { title: "College team profile" };
type Props = CfbPageProps & { params: Promise<{ id: string }> };

async function Content({ params, searchParams }: Props) {
  const today = getFootballToday();
  const season = await readCfbSeason(searchParams, today);
  const { id } = await params;
  if (!isCfbId(id)) notFound();
  let profile;
  try {
    profile = await getCfbTeam(id, season);
  } catch {
    return <CfbUnavailable title="Team profile" />;
  }
  if (!profile) notFound();
  // The class that signs during this season. Recruiting never breaks the page.
  const recruiting = await getCfbRecruiting(profile.season + 1).catch(() => null);
  const panel = recruiting && (
    <TeamRecruiting
      teamId={profile.team.teamId}
      teamName={profile.team.name}
      year={recruiting.year}
      teams={recruiting.teams}
      prospects={recruiting.prospects}
      season={profile.season}
    />
  );
  const hasClass =
    recruiting &&
    (recruiting.teams.some((t) => t.teamId === profile.team.teamId) ||
      recruiting.prospects.some((p) => p.commit?.teamId === profile.team.teamId));
  return (
    <div data-testid="cfb-team-content">
      <CfbTeamProfile
        profile={profile}
        recruiting={hasClass ? panel : undefined}
        asOfDate={await today}
        chart={await teamChartColor("cfb", profile.team.teamId)}
      />
    </div>
  );
}

export default function CollegeTeamPage(props: Props) {
  return (
    <div data-testid="cfb-team-shell">
      <DataReveal fallback={<CfbLoading title="Team profile" />}>
        <Content {...props} />
      </DataReveal>
    </div>
  );
}
