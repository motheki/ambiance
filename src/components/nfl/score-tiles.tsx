import { IntentLink as Link } from "@/components/intent-link";
import { EntityImage } from "@/components/data/entity-image";
import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { gameHref } from "@/components/nfl-ui";
import { formatCount, MISSING } from "@/lib/format";
import { kickoff, kickoffTime } from "@/components/nfl/game-bits";
import { cn } from "@/lib/utils";

/**
 * Compact score cards: two rows of logo, abbreviation and score, the winner
 * in full weight. `detail` adds the status line (Final or kickoff time).
 */
export type TileDetail = false | "status" | "time" | "result";
export function ScoreTiles({
  games,
  teams,
  className,
  detail = false,
}: {
  games: NflGame[];
  teams: NflTeam[];
  className?: string;
  /** "status" adds Final or the kickoff; "time" the kickoff time alone, under a
   * day heading; "result" is for past games, where an unplayed one has no result. */
  detail?: TileDetail;
}) {
  const byId = new Map(teams.map((team) => [team.id, team]));
  return (
    <ul
      className={cn(
        "grid grid-cols-[repeat(auto-fill,minmax(min(10rem,100%),1fr))] gap-2 sm:grid-cols-[repeat(auto-fill,minmax(13rem,1fr))]",
        className,
      )}
    >
      {games.map((game) => {
        const sides = [
          { id: game.awayTeam, score: game.awayScore, other: game.homeScore },
          { id: game.homeTeam, score: game.homeScore, other: game.awayScore },
        ];
        const scored = game.completed || sides.some(({ score }) => score !== null);
        const label = sides
          .map(({ id, score }) =>
            scored
              ? `${byId.get(id)?.name ?? id} ${score ?? "unavailable"}`
              : (byId.get(id)?.name ?? id),
          )
          .join(scored ? ", " : " at ");
        const status = game.completed
          ? (game.status ?? "Final")
          : scored
            ? "In progress"
            : detail === "result"
              ? "No result"
              : detail === "time"
                ? kickoffTime(game.date)
                : kickoff(game.date);
        return (
          <li key={game.id}>
            <Link
              href={gameHref(game.id)}
              transitionTypes={["nav-forward"]}
              aria-label={
                game.completed
                  ? `Final: ${label}`
                  : `${label}, ${scored ? "in progress" : detail === "result" ? "no result" : `scheduled ${status}`}`
              }
              className="flex flex-col gap-1 rounded-lg border dotted-edge bg-card px-3 py-2 transition-colors hover:bg-accent/50"
            >
              {sides.map(({ id, score, other }) => {
                const team = byId.get(id);
                const won = game.completed && score !== null && other !== null && score > other;
                const lost = game.completed && score !== null && other !== null && score < other;
                return (
                  <span key={id} className="flex items-center gap-2 text-sm">
                    <EntityImage
                      decorative
                      src={team?.logo}
                      name={team?.name ?? id}
                      size="xs"
                      kind="logo"
                    />
                    <span
                      className={cn(
                        "flex-1",
                        won ? "font-semibold" : lost && "text-muted-foreground",
                      )}
                    >
                      {team?.abbreviation ?? team?.name ?? id}
                    </span>
                    <span
                      className={cn(
                        "tabular-nums",
                        won ? "font-semibold" : lost && "text-muted-foreground",
                      )}
                    >
                      {scored ? formatCount(score) : MISSING}
                    </span>
                  </span>
                );
              })}
              {detail && (
                <span className="border-t border-border pt-1 text-xs text-muted-foreground">
                  {status}
                </span>
              )}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
