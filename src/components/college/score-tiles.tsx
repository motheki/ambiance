import { IntentLink as Link } from "@/components/intent-link";
import { EntityImage } from "@/components/data/entity-image";
import { formatCount, MISSING } from "@/lib/format";
import { kickoff, kickoffTime } from "@/components/nfl/game-bits";
import { RankNumber } from "@/components/college/team-mark";
import { cfbGameHref, cfbLogo } from "@/components/cfb-ui";
import { cn } from "@/lib/utils";

export type TileSide = {
  teamId: string;
  name: string;
  abbreviation: string | null;
  logo: string | null;
  rank: number | null;
  points: number | null;
};
export type TileGame = {
  gameId: string;
  date: string | null;
  completed: boolean;
  neutral?: boolean;
  notes?: string | null;
  away: TileSide;
  home: TileSide;
};

/** Ranked teams first, then kickoff order: the games people look for. */
export function featuredOrder<T extends TileGame>(games: readonly T[]): T[] {
  const best = (game: T) => Math.min(game.away.rank ?? 99, game.home.rank ?? 99);
  return [...games].sort(
    (a, b) =>
      best(a) - best(b) ||
      (a.date ?? "").localeCompare(b.date ?? "") ||
      a.gameId.localeCompare(b.gameId),
  );
}

export function tileStatus(game: TileGame, detail: "status" | "time" | "result") {
  const scored = game.away.points !== null || game.home.points !== null;
  if (game.completed) return "Final";
  if (scored) return "In progress";
  if (detail === "result") return "No result";
  if (!game.date) return "Date unavailable";
  return detail === "time" ? kickoffTime(game.date) : kickoff(game.date);
}

/**
 * The college score card, matching the NFL one: two rows of logo, rank,
 * abbreviation and score with the winner in full weight.
 */
export function CfbScoreTiles({
  games,
  className,
  detail = false,
}: {
  games: TileGame[];
  className?: string;
  /** "status" adds Final or the kickoff; "time" the kickoff time alone, under a
   * day heading; "result" is for past games, where an unplayed one has no result. */
  detail?: false | "status" | "time" | "result";
}) {
  return (
    <ul
      className={cn(
        "grid grid-cols-[repeat(auto-fill,minmax(min(10rem,100%),1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]",
        className,
      )}
    >
      {games.map((game) => {
        const sides = [
          { side: game.away, other: game.home },
          { side: game.home, other: game.away },
        ];
        const scored = game.completed || sides.some(({ side }) => side.points !== null);
        const status = tileStatus(game, detail || "status");
        const label = sides
          .map(({ side }) => (scored ? `${side.name} ${side.points ?? "unavailable"}` : side.name))
          .join(scored ? ", " : game.neutral ? " vs " : " at ");
        return (
          <li key={game.gameId}>
            <Link
              href={cfbGameHref(game.gameId)}
              transitionTypes={["nav-forward"]}
              aria-label={
                game.completed
                  ? `Final: ${label}`
                  : `${label}, ${scored ? "in progress" : detail === "result" ? "no result" : `scheduled ${status}`}`
              }
              className="flex flex-col gap-1 rounded-lg border dotted-edge bg-card px-3 py-2 transition-colors hover:bg-accent/50"
            >
              {sides.map(({ side, other }) => {
                const won =
                  game.completed &&
                  side.points !== null &&
                  other.points !== null &&
                  side.points > other.points;
                const lost =
                  game.completed &&
                  side.points !== null &&
                  other.points !== null &&
                  side.points < other.points;
                return (
                  <span key={side.teamId} className="flex items-center gap-2 text-sm">
                    <EntityImage
                      decorative
                      src={side.logo ?? cfbLogo(side.teamId)}
                      name={side.name}
                      size="xs"
                      kind="logo"
                    />
                    <span
                      className={cn(
                        "flex min-w-0 flex-1 items-baseline gap-1",
                        won ? "font-semibold" : lost && "text-muted-foreground",
                      )}
                    >
                      <RankNumber rank={side.rank} className="font-normal" />
                      <span className="truncate">{side.abbreviation || side.name}</span>
                    </span>
                    <span
                      className={cn(
                        "tabular-nums",
                        won ? "font-semibold" : lost && "text-muted-foreground",
                      )}
                    >
                      {scored ? formatCount(side.points) : MISSING}
                    </span>
                  </span>
                );
              })}
              {detail && (
                <span className="truncate border-t border-border pt-1 text-xs text-muted-foreground">
                  {status}
                  {game.notes ? ` · ${game.notes}` : ""}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
