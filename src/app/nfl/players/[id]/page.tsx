import { DataReveal } from "@/components/page-transition";
import { notFound } from "next/navigation";
import { getPlayerProfile, getFootballToday, getPositionPeers } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import { teamChartColor } from "@/lib/football/team-colors";

import { NflPlayerProfile } from "@/components/nfl-player-profile";
import { NflUnavailable, readSeason, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { validId } from "@/components/nfl-ui";
export const metadata = { title: "Player profile" };
type Props = NflPageProps & { params: Promise<{ id: string }> };
async function PlayerContent({ params, searchParams }: Props) {
  const season = await readSeason(searchParams);
  const { id } = await params;
  if (!validId(id)) notFound();
  let profile;
  let requestedTeams;
  try {
    [profile, requestedTeams] = await Promise.all([
      getPlayerProfile(id, season),
      season === undefined ? Promise.resolve(null) : getNflTeams(season),
    ]);
  } catch {
    return <NflUnavailable title="Player profile" />;
  }
  if (!profile) notFound();
  let teams;
  // The percentile profile is an enhancement: its failure never hides the profile.
  const peersRequest = getPositionPeers(profile.player.season, profile.player.position).catch(
    () => null,
  );
  try {
    teams =
      requestedTeams && season === profile.player.season
        ? requestedTeams
        : await getNflTeams(profile.player.season);
  } catch {
    return <NflUnavailable title="Player profile" />;
  }
  return (
    <div data-testid="player-content">
      <NflPlayerProfile
        profile={profile}
        teams={teams}
        asOfDate={await getFootballToday()}
        peers={await peersRequest}
        chart={await teamChartColor("nfl", profile.player.team)}
      />
    </div>
  );
}
export default function PlayerPage(props: Props) {
  return (
    <div data-testid="player-shell">
      <DataReveal fallback={<NflLoading title="Player profile" />}>
        <PlayerContent {...props} />
      </DataReveal>
    </div>
  );
}
