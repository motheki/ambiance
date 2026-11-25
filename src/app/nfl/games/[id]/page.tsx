import { DataReveal } from "@/components/page-transition";
import { notFound } from "next/navigation";
import { getGameProfile } from "@/lib/nfl-server";
import { matchupChartColors } from "@/lib/football/team-colors";

import { NflGameProfile } from "@/components/nfl-game-profile";
import { NflUnavailable } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { validId } from "@/components/nfl-ui";
import { GameInsights, GameInsightsLoading } from "@/components/game-insights";
export const metadata = { title: "Game details" };
type Props = { params: Promise<{ id: string }> };
async function GameContent({ params }: Props) {
  const { id } = await params;
  if (!validId(id)) notFound();
  let profile;
  try {
    profile = await getGameProfile(id);
  } catch {
    return <NflUnavailable title="Game details" />;
  }
  if (!profile) notFound();
  const { game } = profile;
  const side = (teamId: string, score: number | null) => {
    const team = profile.teams.find((t) => t.id === teamId);
    return { abbreviation: team?.abbreviation ?? team?.name ?? teamId, score };
  };
  return (
    <div data-testid="game-content">
      <NflGameProfile
        profile={profile}
        colors={await matchupChartColors("nfl", game.homeTeam, game.awayTeam)}
        insights={
          <DataReveal fallback={<GameInsightsLoading />}>
            <GameInsights
              league="nfl"
              id={game.id}
              home={side(game.homeTeam, game.homeScore)}
              away={side(game.awayTeam, game.awayScore)}
            />
          </DataReveal>
        }
      />
    </div>
  );
}
export default function GamePage(props: Props) {
  return (
    <div data-testid="game-shell">
      <DataReveal fallback={<NflLoading title="Game details" />}>
        <GameContent {...props} />
      </DataReveal>
    </div>
  );
}
