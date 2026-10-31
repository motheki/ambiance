import { Suspense } from "react";
import { getAvailableSeasons, searchPlayers } from "@/lib/nfl-server";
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
  try {
    seasons = await getAvailableSeasons();
    season = requested ?? seasons[0];
    initial =
      season === undefined
        ? null
        : await searchPlayers({ query: "", season, limit: 25, offset: 0 });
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
    />
  );
}
export default function NflPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="nfl-shell" className="flex flex-col gap-8">
      <header className="nfl-hero flex flex-col items-start gap-5 py-10 sm:py-16">
        <Badge variant="outline">FOOTBALL, IN FOCUS</Badge>
        <h1 className="max-w-4xl text-5xl leading-[1.05] font-semibold tracking-tight text-balance sm:text-7xl">
          Every number.
          <br />
          <span className="text-muted-foreground">A different story.</span>
        </h1>
        <p className="max-w-lg text-base text-muted-foreground sm:text-lg">
          The players, teams, and games behind the season.
        </p>
      </header>
      <Suspense fallback={<NflLoading title="Player explorer" />}>
        <ExplorerData searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
