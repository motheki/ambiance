import { PageTransition, DataReveal } from "@/components/page-transition";
import { notFound } from "next/navigation";
import { getPlayerProfile } from "@/lib/nfl-server";
import { getNflTeam } from "@/lib/nfl-teams-server";
import { NflPlayerProfile } from "@/components/nfl-player-profile";
import {
  NflUnavailable,
  readSeason,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { validId } from "@/components/nfl-ui";
export const metadata = { title: "Player profile" };
type Props = NflPageProps & { params: Promise<{ id: string }> };
async function PlayerContent({ params, searchParams }: Props) {
  const season = await readSeason(searchParams);
  const { id } = await params;
  if (!validId(id)) notFound();
  let profile;
  try {
    profile = await getPlayerProfile(id, season);
  } catch {
    return <NflUnavailable title="Player profile" />;
  }
  if (!profile) notFound();
  const team = profile.player.team
    ? await getNflTeam(profile.player.team, profile.player.season)
        .then((value) => value ?? undefined)
        .catch(() => undefined)
    : undefined;
  return (
    <div data-testid="player-content">
      <NflPlayerProfile
        profile={profile}
        team={team}
        asOfDate={new Date().toISOString().slice(0, 10)}
      />
    </div>
  );
}
export default function PlayerPage(props: Props) {
  return (
    <PageTransition>
      <div data-testid="player-shell">
        <DataReveal fallback={<NflLoading title="Player profile" />}>
          <PlayerContent {...props} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
