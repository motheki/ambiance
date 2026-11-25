import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal } from "@/components/page-transition";
import { CfbPlayerProfile } from "@/components/cfb-player-profile";
import { CfbGameLog, CfbGameLogSkeleton, type GameLogEntry } from "@/components/college/game-log";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { isCfbId } from "@/components/cfb-ui";
import { getCfbGame, getCfbPlayer, getCfbTeam } from "@/lib/cfb-server";
import { teamChartColor } from "@/lib/football/team-colors";

export const metadata = { title: "College player profile" };
type Props = CfbPageProps & { params: Promise<{ id: string }> };

/**
 * The player's line in each completed team game, read from the game box
 * scores. Each game is cached on its own and shared by every player of both
 * teams, so this streams in after the profile without blocking it.
 */
async function GameLog({
  playerId,
  teamId,
  season,
  group,
  name,
}: {
  playerId: string;
  teamId: string;
  season: number;
  group: string | null;
  name: string;
}) {
  const team = await getCfbTeam(teamId, season).catch(() => null);
  if (!team) return null;
  const games = team.team.schedule.filter((game) => game.completed);
  const boxes = await Promise.all(games.map((game) => getCfbGame(game.gameId).catch(() => null)));
  const entries: GameLogEntry[] = games.map((game, index) => {
    const box = boxes[index]?.box;
    // A box score that lists neither side as this team cannot place the player:
    // that is "no box", never a false DNP.
    const side =
      box?.home.teamId === teamId ? box.home : box?.away.teamId === teamId ? box.away : null;
    return {
      game,
      stats: side?.players.find((player) => player.playerId === playerId)?.stats ?? null,
      boxScore: side !== null,
    };
  });
  return <CfbGameLog entries={entries} season={season} group={group} name={name} />;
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
                teamId={player.teamId}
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
