import { getFootballToday } from "@/lib/nfl-server";
import { notFound } from "next/navigation";
import { DataReveal, PageTransition } from "@/components/page-transition";
import { CfbTeamProfile } from "@/components/cfb-team-profile";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { isCfbId } from "@/components/cfb-ui";
import { getCfbTeam } from "@/lib/cfb-server";

export const metadata = { title: "College team profile" };
type Props = CfbPageProps & { params: Promise<{ id: string }> };

async function Content({ params, searchParams }: Props) {
  const season = await readCfbSeason(searchParams, getFootballToday());
  const { id } = await params;
  if (!isCfbId(id)) notFound();
  let profile;
  try {
    profile = await getCfbTeam(id, season);
  } catch {
    return <CfbUnavailable title="Team profile" />;
  }
  if (!profile) notFound();
  return (
    <div data-testid="cfb-team-content">
      <CfbTeamProfile profile={profile} />
    </div>
  );
}

export default function CollegeTeamPage(props: Props) {
  return (
    <PageTransition>
      <div data-testid="cfb-team-shell">
        <DataReveal fallback={<CfbLoading title="Team profile" />}>
          <Content {...props} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
