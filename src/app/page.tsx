import { PageTransition, DataReveal } from "@/components/page-transition";
import { getAvailableSeasons, searchPlayers } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import type { NflTeam } from "@/lib/nfl-types";
import { NflExplorer } from "@/components/nfl-explorer";
import {
  NflUnavailable,
  readSeason,
  type NflPageProps,
} from "@/components/nfl-data-boundary";
import { NflLoading, NoData } from "@/components/nfl-shared";
import { Badge } from "@/components/ui/badge";
async function ExplorerData({ searchParams }: NflPageProps) {
  const requested = await readSeason(searchParams);
  let seasons: number[];
  let initial;
  let season;
  let teams: NflTeam[] = [];
  try {
    seasons = await getAvailableSeasons();
    season = requested ?? seasons[0];
    if (season !== undefined) {
      [initial, teams] = await Promise.all([
        searchPlayers({ query: "", season, limit: 25, offset: 0 }),
        getNflTeams(season),
      ]);
    }
  } catch {
    return <NflUnavailable />;
  }
  if (!initial)
    return (
      <NoData
        title="No seasons available yet"
        detail="Player search will be available as records are imported."
      />
    );
  return (
    <NflExplorer
      key={season}
      initial={initial}
      season={season}
      seasons={seasons}
      teams={teams}
    />
  );
}
export default function NflPage({ searchParams }: NflPageProps) {
  return (
    <PageTransition>
      <div data-testid="nfl-shell" className="flex flex-col gap-8">
        <header className="flex flex-col items-start gap-5 border-b border-border pb-10 pt-4 sm:pb-12 sm:pt-8">
          <Badge variant="outline">FOOTBALL, IN FOCUS</Badge>
          <h1 className="max-w-4xl text-5xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-6xl lg:text-7xl">
            Ask a question.
            <br />
            <span className="text-muted-foreground">Follow the numbers.</span>
          </h1>
          <p className="max-w-lg text-base text-muted-foreground sm:text-lg">
            Explore NFL history through player statistics, season leaders, and
            the games behind them.
          </p>
        </header>
        <DataReveal fallback={<NflLoading title="Player explorer" embedded />}>
          <ExplorerData searchParams={searchParams} />
        </DataReveal>
      </div>
    </PageTransition>
  );
}
