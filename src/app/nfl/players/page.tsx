import { DataReveal } from "@/components/page-transition";
import { getAvailableSeasons, searchPlayers } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import type { NflTeam } from "@/lib/nfl-types";
import { NflExplorer } from "@/components/nfl-explorer";
import { NflUnavailable, readSeason, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading, NoData } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "NFL players" };

async function ExplorerData({ searchParams }: NflPageProps) {
  const [requested, query] = await Promise.all([readSeason(searchParams), searchParams]);
  const q = typeof query.q === "string" ? query.q.trim().slice(0, 100) : "";
  let seasons: number[];
  let initial;
  let season;
  let teams: NflTeam[] = [];
  try {
    seasons = await getAvailableSeasons();
    season = requested ?? seasons[0];
    if (season !== undefined) {
      [initial, teams] = await Promise.all([
        searchPlayers({ query: q, season, limit: 25, offset: 0 }),
        getNflTeams(season),
      ]);
    }
  } catch {
    return <NflUnavailable title="Players" />;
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
      key={`${season}:${q}`}
      initial={initial}
      initialQuery={q}
      season={season}
      seasons={seasons}
      teams={teams}
    />
  );
}

export default function NflPlayersPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="nfl-shell" className="flex flex-col gap-5">
      <PageHeader title="Players" />
      <DataReveal fallback={<NflLoading title="Players" embedded />}>
        <ExplorerData searchParams={searchParams} />
      </DataReveal>
    </div>
  );
}
