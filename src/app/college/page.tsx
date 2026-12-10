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
import { getCfbBracket } from "@/components/college/playoff-source";
import {
  getCfbLeaders,
  getCfbOverview,
  getCfbScoreboard,
  getCfbSeasons,
  getCfbWeeks,
} from "@/lib/cfb-server";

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
  let bracket;
  let seasons: number[] = [];
  // A failed section is "unavailable", never shown as an empty week or season.
  const failed = { scoreboard: false, leaders: false };
  try {
    [overview, scoreboard, leaders, bracket] = await Promise.all([
      getCfbOverview(season),
      getCfbScoreboard({ season, subdivision: "fbs" }).catch(() => {
        failed.scoreboard = true;
        return null;
      }),
      getCfbLeaders(season).catch(() => {
        failed.leaders = true;
        return null;
      }),
      // The bracket is an addition: without it the page still shows its season.
      getCfbWeeks(season)
        .then((schedule) => schedule && getCfbBracket(schedule, "fbs"))
        .catch(() => null),
    ]);
    if (!overview) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!overview)
    return <CfbNoSeason title={title} pathname="/college" seasons={seasons} requested={season} />;
  return (
    <div data-testid="cfb-content">
      <CfbLanding
        overview={overview}
        scoreboard={scoreboard}
        leaders={leaders}
        bracket={bracket}
        unavailable={failed}
      />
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
