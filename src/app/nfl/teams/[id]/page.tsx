import { DataReveal } from "@/components/page-transition";
import { notFound } from "next/navigation";
import { getTeamProfile, getFootballToday, getNflDirectory } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import { teamChartColor } from "@/lib/football/team-colors";

import { NflTeamProfile } from "@/components/nfl-team-profile";
import { NflUnavailable, readSeason, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { footballTeamId } from "@/lib/football/ids";
export const metadata = { title: "Team profile" };
type Props = NflPageProps & { params: Promise<{ id: string }> };
async function TeamContent({ params, searchParams }: Props) {
  const season = await readSeason(searchParams);
  const { id } = await params;
  let canonicalId;
  try {
    canonicalId = footballTeamId(id);
  } catch {
    notFound();
  }
  let profile;
  let requestedTeams;
  try {
    [profile, requestedTeams] = await Promise.all([
      getTeamProfile(canonicalId, season),
      season === undefined ? Promise.resolve(null) : getNflTeams(season),
    ]);
  } catch {
    return <NflUnavailable title="Team profile" />;
  }
  if (!profile) notFound();
  let teams;
  // The division standing is an enhancement: without the league schedule the profile still renders.
  const league = getNflDirectory(profile.season, "games").catch(() => null);
  try {
    teams =
      requestedTeams && season === profile.season
        ? requestedTeams
        : await getNflTeams(profile.season);
  } catch {
    return <NflUnavailable title="Team profile" />;
  }
  const directory = await league;
  return (
    <div data-testid="team-content">
      <NflTeamProfile
        profile={profile}
        teams={teams}
        asOfDate={await getFootballToday()}
        seasons={profile.seasons ?? [profile.season]}
        leagueGames={directory?.season === profile.season ? directory.games : null}
        chart={await teamChartColor("nfl", profile.team.id)}
      />
    </div>
  );
}
export default function TeamPage(props: Props) {
  return (
    <div data-testid="team-shell">
      <DataReveal fallback={<NflLoading title="Team profile" />}>
        <TeamContent {...props} />
      </DataReveal>
    </div>
  );
}
