import { Suspense } from "react";
import { DataReveal } from "@/components/page-transition";
import { getAvailableSeasons } from "@/lib/nfl-server";
import { getNflTeams } from "@/lib/nfl-teams-server";
import { NflUnavailable, readSeason, type NflPageProps } from "@/components/nfl-data-boundary";
import { NflLoading, NoData } from "@/components/nfl-shared";
import { NflQuestion } from "@/components/nfl-question";
import { PageHeader } from "@/components/layout/page-header";
import { SeasonPicker } from "@/components/season-picker";
import { Skeleton } from "@/components/ui/skeleton";
import { getNflLeaderBoards, LEADER_GROUPS } from "@/components/nfl/leaders-source";
import { BOARD_GRID, LeaderBoardCard, teamsByAbbreviation } from "@/components/nfl/leader-board";
import { LeaderTabs } from "@/components/nfl/leader-tabs";

export const metadata = { title: "NFL leaders" };

async function Boards({ season }: { season: number }) {
  const [groups, teams] = await Promise.all([
    getNflLeaderBoards(season),
    getNflTeams(season).catch(() => []),
  ]);
  const byAbbreviation = teamsByAbbreviation(teams);
  if (groups.every((group) => group.boards.every((board) => !board.rows.length)))
    return <NoData title="No statistics yet" detail="Leaders appear once games are recorded." />;
  return (
    <LeaderTabs
      groups={groups.map((group) => ({
        id: group.id,
        label: group.label,
        content: (
          <div className={BOARD_GRID}>
            {group.boards.map((board) => (
              <LeaderBoardCard
                key={board.key}
                board={board}
                season={season}
                teams={byAbbreviation}
              />
            ))}
          </div>
        ),
      }))}
    />
  );
}

function BoardsSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-col gap-3">
      <Skeleton className="h-10 w-full max-w-lg" />
      <div className={BOARD_GRID}>
        {LEADER_GROUPS[0].boards.map((board) => (
          <Skeleton key={board.key} className="h-72" />
        ))}
      </div>
    </div>
  );
}

async function Leaders({ searchParams }: NflPageProps) {
  const requested = await readSeason(searchParams);
  let seasons: number[];
  try {
    seasons = await getAvailableSeasons();
  } catch {
    return <NflUnavailable title="Leaders" />;
  }
  const season = requested ?? seasons[0];
  if (season === undefined)
    return (
      <NoData
        title="No seasons available yet"
        detail="Leaders appear once a season is available."
      />
    );
  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Leaders"
        meta={<span>{season} regular season</span>}
        actions={<SeasonPicker pathname="/nfl/leaders" selected={season} seasons={seasons} />}
      />
      <NflQuestion season={season} />
      <Suspense fallback={<BoardsSkeleton />}>
        <Boards season={season} />
      </Suspense>
    </div>
  );
}

export default function NflLeadersPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="nfl-leaders-shell">
      <DataReveal fallback={<NflLoading title="NFL leaders" />}>
        <Leaders searchParams={searchParams} />
      </DataReveal>
    </div>
  );
}
