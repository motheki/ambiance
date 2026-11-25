import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal, PageTransition } from "@/components/page-transition";
import { CfbLeadersPage } from "@/components/cfb-leaders";
import { CfbNoSeason } from "@/components/cfb-empty";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { getCfbLeaders, getCfbSeasons } from "@/lib/cfb-server";

export const metadata = {
  title: "College stat leaders",
  description: "National FBS statistical leaders by category and season.",
};
const title = "Stat leaders.";

async function Content({ searchParams }: CfbPageProps) {
  const season = await readCfbSeason(searchParams, getFootballToday());
  let leaders;
  let seasons: number[] = [];
  try {
    leaders = await getCfbLeaders(season);
    if (!leaders) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!leaders)
    return (
      <CfbNoSeason title={title} pathname="/college/leaders" seasons={seasons} requested={season} />
    );
  return (
    <div data-testid="cfb-leaders-content">
      <CfbLeadersPage leaders={leaders} />
    </div>
  );
}

export default function CollegeLeadersPage(props: CfbPageProps) {
  return (
    <PageTransition>
      <div data-testid="cfb-leaders-shell">
        <DataReveal fallback={<CfbLoading title={title} />}>
          <Content {...props} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
