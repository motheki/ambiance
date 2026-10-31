import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getAvailableSeasons, getTeamProfile } from "@/lib/nfl-server";
import { NflTeamProfile } from "@/components/nfl-team-profile";
import {
  NflUnavailable,
  readSeason,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading } from "@/components/nfl-shared";
import { validId } from "@/components/nfl-ui";
export const metadata = { title: "Team profile" };
type Props = NflPageProps & { params: Promise<{ id: string }> };
async function TeamContent({ params, searchParams }: Props) {
  const season = await readSeason(searchParams);
  const { id } = await params;
  if (!validId(id)) notFound();
  let profile, seasons;
  try {
    [profile, seasons] = await Promise.all([
      getTeamProfile(id, season),
      getAvailableSeasons(),
    ]);
  } catch {
    return <NflUnavailable title="Team profile" />;
  }
  if (!profile) notFound();
  return (
    <div data-testid="team-content">
      <NflTeamProfile profile={profile} seasons={seasons} />
    </div>
  );
}
export default function TeamPage(props: Props) {
  return (
    <div data-testid="team-shell">
      <Suspense fallback={<NflLoading title="Team profile" />}>
        <TeamContent {...props} />
      </Suspense>
    </div>
  );
}
