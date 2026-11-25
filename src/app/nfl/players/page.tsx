import { DataReveal } from "@/components/page-transition";
import { getAvailableSeasons, searchPlayers } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import type { NflTeam } from "@/lib/nfl-types";
import { NflExplorer } from "@/components/nfl-explorer";
import { POSITIONS } from "@/components/nfl-ui";
import { NflUnavailable, readSeason, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading, NoData } from "@/components/nfl-shared";
import { PageHeader } from "@/components/layout/page-header";

export const metadata = { title: "NFL players" };

const text = (value: string | string[] | undefined, max: number) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";

async function ExplorerData({ searchParams }: NflPageProps) {
  const [requested, query] = await Promise.all([readSeason(searchParams), searchParams]);
  const q = text(query.q, 100);
  const position = POSITIONS.includes(text(query.position, 8)) ? text(query.position, 8) : "";
  const team = /^\d{1,4}$/.test(text(query.team, 8)) ? text(query.team, 8) : "";
  let seasons: number[];
  let initial;
  let season;
  let teams: NflTeam[] = [];
  try {
    seasons = await getAvailableSeasons();
    season = requested ?? seasons[0];
    if (season !== undefined) {
      [initial, teams] = await Promise.all([
        searchPlayers({
          query: q,
          season,
          position: position || undefined,
          team: team || undefined,
          limit: 25,
          offset: 0,
        }),
        getNflTeams(season),
      ]);
    }
  } catch {
    return <NflUnavailable title="Players" />;
  }
  if (!initial || season === undefined)
    return (
      <NoData
        title="No seasons available yet"
        detail="Players appear once a season is available."
      />
    );
  return (
    <NflExplorer
      key={`${season}:${q}`}
      initial={initial}
      initialQuery={q}
      initialPosition={position}
      initialTeam={teams.some((item) => item.id === team) ? team : ""}
      season={season}
      seasons={seasons}
      teams={teams}
    />
  );
}

export default function NflPlayersPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="nfl-shell" className="flex flex-col gap-4">
      <PageHeader title="Players" />
      <DataReveal fallback={<NflLoading title="Players" embedded />}>
        <ExplorerData searchParams={searchParams} />
      </DataReveal>
    </div>
  );
}
