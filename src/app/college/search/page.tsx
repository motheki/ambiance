import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal, PageTransition } from "@/components/page-transition";
import { CfbNoSeason } from "@/components/cfb-empty";
import { CfbSearchResults } from "@/components/cfb-search";
import {
  CfbLoading,
  CfbUnavailable,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { getCfbSeasons, searchCfb } from "@/lib/cfb-server";

export const metadata = { title: "College football search" };
const title = "Find a player or team.";

async function Content({ searchParams }: CfbPageProps) {
  const season = await readCfbSeason(searchParams, getFootballToday());
  const { q } = await searchParams;
  const query = (typeof q === "string" ? q : "").trim().slice(0, 64);
  let result;
  let seasons: number[] = [];
  try {
    result = await searchCfb(query, season);
    if (!result) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!result)
    return <CfbNoSeason title={title} pathname="/college" seasons={seasons} requested={season} />;
  return (
    <div data-testid="cfb-search-content">
      <CfbSearchResults result={result} query={query} />
    </div>
  );
}

export default function CollegeSearchPage(props: CfbPageProps) {
  return (
    <PageTransition>
      <div data-testid="cfb-search-shell">
        <DataReveal fallback={<CfbLoading title={title} />}>
          <Content {...props} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
