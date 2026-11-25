import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal } from "@/components/page-transition";
import { CfbLanding } from "@/components/cfb-landing";
import { CfbNoSeason } from "@/components/cfb-empty";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { getCfbLeaders, getCfbOverview, getCfbScoreboard, getCfbSeasons } from "@/lib/cfb-server";

export const metadata = {
  title: "College football",
  description:
    "College football by season: this week's games, the AP Top 25, national leaders and conference standings.",
};
const title = "College football";

async function Content({ searchParams }: CfbPageProps) {
  const season = await readCfbSeason(searchParams, getFootballToday());
  let overview;
  let scoreboard;
  let leaders;
  let seasons: number[] = [];
  try {
    [overview, scoreboard, leaders] = await Promise.all([
      getCfbOverview(season),
      getCfbScoreboard({ season, subdivision: "fbs" }).catch(() => null),
      getCfbLeaders(season).catch(() => null),
    ]);
    if (!overview) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!overview)
    return <CfbNoSeason title={title} pathname="/college" seasons={seasons} requested={season} />;
  return (
    <div data-testid="cfb-content">
      <CfbLanding overview={overview} scoreboard={scoreboard} leaders={leaders} />
    </div>
  );
}

export default function CollegePage(props: CfbPageProps) {
  return (
    <div data-testid="cfb-shell">
      <DataReveal fallback={<CfbLoading title={title} />}>
        <Content {...props} />
      </DataReveal>
    </div>
  );
}
