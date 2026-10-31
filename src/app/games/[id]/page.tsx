import { PageTransition, DataReveal } from "@/components/page-transition";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getGameProfile } from "@/lib/nfl-server";
import { NflGameProfile } from "@/components/nfl-game-profile";
import { NflUnavailable } from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { validId } from "@/components/nfl-ui";
export const metadata = { title: "Game details" };
type Props = { params: Promise<{ id: string }> };
async function GameContent({ params }: Props) {
  await connection();
  const { id } = await params;
  if (!validId(id)) notFound();
  let profile;
  try {
    profile = await getGameProfile(id);
  } catch {
    return <NflUnavailable title="Game details" />;
  }
  if (!profile) notFound();
  return (
    <div data-testid="game-content">
      <NflGameProfile profile={profile} />
    </div>
  );
}
export default function GamePage(props: Props) {
  return (
    <PageTransition>
      <div data-testid="game-shell">
        <DataReveal fallback={<NflLoading title="Game details" />}>
          <GameContent {...props} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
