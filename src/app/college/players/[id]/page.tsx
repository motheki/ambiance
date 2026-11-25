import { getFootballToday } from "@/lib/nfl-server";
import { notFound } from "next/navigation";
import { DataReveal, PageTransition } from "@/components/page-transition";
import { CfbPlayerProfile } from "@/components/cfb-player-profile";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { isCfbId } from "@/components/cfb-ui";
import { getCfbPlayer } from "@/lib/cfb-server";

export const metadata = { title: "College player profile" };
type Props = CfbPageProps & { params: Promise<{ id: string }> };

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
  return (
    <div data-testid="cfb-player-content">
      <CfbPlayerProfile profile={profile} />
    </div>
  );
}

export default function CollegePlayerPage(props: Props) {
  return (
    <PageTransition>
      <div data-testid="cfb-player-shell">
        <DataReveal fallback={<CfbLoading title="Player profile" />}>
          <Content {...props} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
