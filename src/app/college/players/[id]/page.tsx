import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal } from "@/components/page-transition";
import { CfbPlayerProfile } from "@/components/cfb-player-profile";
import { CfbGameLog, CfbGameLogSkeleton } from "@/components/college/game-log";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { isCfbId } from "@/components/cfb-ui";
import { getCfbPlayer, getCfbPlayerGames } from "@/lib/cfb-server";
import { teamChartColor } from "@/lib/football/team-colors";

export const metadata = { title: "College player profile" };
type Props = CfbPageProps & { params: Promise<{ id: string }> };

/**
 * The player's line in each completed team game, from one read of the game box
 * scores. It streams in after the profile without blocking it.
 */
async function GameLog({
  playerId,
  season,
  group,
  name,
}: {
  playerId: string;
  season: number;
  group: string | null;
  name: string;
}) {
  const log = await getCfbPlayerGames(playerId, season).catch(() => null);
  if (!log) return null;
  return <CfbGameLog entries={log.entries} season={season} group={group} name={name} />;
}

async function Content({ params, searchParams }: Props) {
  const season = await readCfbSeason(searchParams, getFootballToday());
  const { id } = await params;
  if (!isCfbId(id)) notFound();
  let profile;
  try {
    profile = await getCfbPlayer(id, season);
  } catch {
    return <CfbUnavailable title="Player profile" />;
  }
  if (!profile) notFound();
  const { player } = profile;
  return (
    <div data-testid="cfb-player-content">
      <CfbPlayerProfile
        profile={profile}
        chart={await teamChartColor("cfb", player.teamId)}
        gameLog={
          profile.team ? (
            <Suspense fallback={<CfbGameLogSkeleton />}>
              <GameLog
                playerId={player.playerId}
                season={profile.season}
                group={player.group}
                name={player.name}
              />
            </Suspense>
          ) : undefined
        }
      />
    </div>
  );
}

export default function CollegePlayerPage(props: Props) {
  return (
    <div data-testid="cfb-player-shell">
      <DataReveal fallback={<CfbLoading title="Player profile" />}>
        <Content {...props} />
      </DataReveal>
    </div>
  );
}
