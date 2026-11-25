import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { NoData } from "@/components/nfl-shared";
import { DivisionGrid } from "@/components/nfl/division-grid";

/** The team directory is the standings: every club in its division with record and differential. */
export function NflTeams({
  teams,
  games,
  season,
}: {
  teams: NflTeam[];
  games: NflGame[];
  season: number;
}) {
  return teams.length ? (
    <DivisionGrid teams={teams} games={games} season={season} />
  ) : (
    <NoData title="No teams found" detail="Try another season." />
  );
}
