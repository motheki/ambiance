import { Suspense } from "react";
import { notFound } from "next/navigation";
import { CfbGameProfile, sideName } from "@/components/cfb-game-profile";
import { GameInsights, GameInsightsLoading } from "@/components/game-insights";
import { CfbLoading, CfbUnavailable } from "@/components/cfb-shared";
import { isCfbId } from "@/components/cfb-ui";
import { getCfbGame } from "@/lib/cfb-server";
import { matchupChartColors } from "@/lib/football/team-colors";

export const metadata = { title: "College game" };
type Props = { params: Promise<{ id: string }> };

async function Content({ params }: Props) {
  const { id } = await params;
  if (!isCfbId(id)) notFound();
  let profile;
  try {
    profile = await getCfbGame(id);
  } catch {
    return <CfbUnavailable title="Game" />;
  }
  if (!profile) notFound();
  return (
    <div data-testid="cfb-game-content">
      <CfbGameProfile
        profile={profile}
        colors={await matchupChartColors("cfb", profile.game.home.teamId, profile.game.away.teamId)}
        insights={
          <Suspense fallback={<GameInsightsLoading />}>
            <GameInsights
              league="cfb"
              id={profile.game.gameId}
              home={{
                abbreviation: sideName(profile.game.home),
                score: profile.game.home.points,
              }}
              away={{
                abbreviation: sideName(profile.game.away),
                score: profile.game.away.points,
              }}
            />
          </Suspense>
        }
      />
    </div>
  );
}

export default function CollegeGamePage(props: Props) {
  return (
    <div data-testid="cfb-game-shell">
      <Suspense fallback={<CfbLoading title="Game" />}>
        <Content {...props} />
      </Suspense>
    </div>
  );
}
