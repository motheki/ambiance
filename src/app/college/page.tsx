import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal, PageTransition } from "@/components/page-transition";
import { CfbLanding } from "@/components/cfb-landing";
import { CfbNoSeason } from "@/components/cfb-empty";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { getCfbOverview, getCfbSeasons } from "@/lib/cfb-server";

export const metadata = {
  title: "College football",
  description:
    "College football by season: the AP Top 25, conference standings, team and player profiles, and national stat leaders.",
};
const title = "College football.";

async function Content({ searchParams }: CfbPageProps) {
  const season = await readCfbSeason(searchParams, getFootballToday());
  let overview;
  let seasons: number[] = [];
  try {
    overview = await getCfbOverview(season);
    if (!overview) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!overview)
    return <CfbNoSeason title={title} pathname="/college" seasons={seasons} requested={season} />;
  return (
    <div data-testid="cfb-content">
      <CfbLanding overview={overview} />
    </div>
  );
}

export default function CollegePage(props: CfbPageProps) {
  return (
    <PageTransition>
      <div data-testid="cfb-shell">
        <DataReveal fallback={<CfbLoading title={title} />}>
          <Content {...props} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
