import "server-only";
import { IntentLink as Link } from "@/components/intent-link";
import { searchPlayers } from "@/lib/nfl-server";
import type { NflGame, NflPlayer, NflTeam } from "@/lib/nfl-types";
import { EntityImage } from "@/components/data/entity-image";
import { RankedList } from "@/components/data/ranked-list";
import { defaultGameWeeks, splitGames } from "@/components/nfl-order";
import { gameHref, gameWeekLabel, playerHref } from "@/components/nfl-ui";
import { formatCount, MISSING } from "@/lib/format";
import { cn } from "@/lib/utils";

const LEADERS = [
  { key: "passingYards", label: "Passing yards", short: "Pass yds", position: "QB" },
  { key: "rushingYards", label: "Rushing yards", short: "Rush yds", position: "RB" },
  { key: "receivingYards", label: "Receiving yards", short: "Rec yds", position: "WR" },
] as const;
export type NflLeaderCategory = {
  key: (typeof LEADERS)[number]["key"];
  label: string;
  short: string;
  rows: NflPlayer[];
};

/**
 * Yardage leaders from the season's browse order, which ranks each position
 * by production. A few extra rows are read so the list can be re-sorted by
 * the statistic itself.
 */
export async function getNflLeaders(season: number | undefined, size = 5) {
  return Promise.all(
    LEADERS.map(async ({ key, label, short, position }): Promise<NflLeaderCategory> => {
      const result = await searchPlayers({
        query: "",
        season,
        position,
        limit: size + 5,
        offset: 0,
      });
      const rows = result.players
        .filter((player) => typeof player[key] === "number")
        .sort((a, b) => (b[key] ?? 0) - (a[key] ?? 0))
        .slice(0, size);
      return { key, label, short, rows };
    }),
  );
}

export function NflLeaderList({
  category,
  teams,
  season,
}: {
  category: NflLeaderCategory;
  teams: NflTeam[];
  season: number;
}) {
  const abbreviation = new Map(teams.map((team) => [team.id, team.abbreviation ?? team.name]));
  return (
    <RankedList
      label={`${category.label} leaders`}
      rows={category.rows.map((player) => ({
        key: player.id,
        name: player.name,
        href: playerHref(player.id, season),
        image: player.headshot,
        imageKind: "headshot",
        detail: player.team ? (abbreviation.get(player.team) ?? null) : null,
        value: formatCount(player[category.key]),
      }))}
    />
  );
}

/** The most recent week with results, as compact score tiles. */
export function latestResults(games: NflGame[], asOfDate: string) {
  const { scores } = defaultGameWeeks(games, asOfDate);
  const week = games
    .filter(
      (game) =>
        game.completed && game.seasonType === scores.type && String(game.week) === scores.week,
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  return {
    label: scores.week ? gameWeekLabel(scores.type, Number(scores.week)) : null,
    games: week,
  };
}

export function nextGames(games: NflGame[], asOfDate: string) {
  const { schedule } = defaultGameWeeks(games, asOfDate);
  const week = splitGames(games, asOfDate).upcoming.filter(
    (game) => game.seasonType === schedule.type && String(game.week) === schedule.week,
  );
  return {
    label: schedule.week ? gameWeekLabel(schedule.type, Number(schedule.week)) : null,
    games: week,
  };
}

export function ScoreTiles({
  games,
  teams,
  className,
}: {
  games: NflGame[];
  teams: NflTeam[];
  className?: string;
}) {
  const byId = new Map(teams.map((team) => [team.id, team]));
  return (
    <ul
      className={cn(
        "grid grid-cols-[repeat(auto-fill,minmax(min(13rem,100%),1fr))] gap-2",
        className,
      )}
    >
      {games.map((game) => {
        const sides = [
          { id: game.awayTeam, score: game.awayScore, other: game.homeScore },
          { id: game.homeTeam, score: game.homeScore, other: game.awayScore },
        ];
        const label = sides
          .map(({ id, score }) => `${byId.get(id)?.name ?? id} ${score ?? "unavailable"}`)
          .join(", ");
        return (
          <li key={game.id}>
            <Link
              href={gameHref(game.id)}
              transitionTypes={["nav-forward"]}
              aria-label={game.completed ? `Final: ${label}` : `${label}, scheduled`}
              className="flex flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2 shadow-elevation-1 hover:bg-accent/50"
            >
              {sides.map(({ id, score, other }) => {
                const team = byId.get(id);
                const won = game.completed && score !== null && other !== null && score > other;
                return (
                  <span key={id} className="flex items-center gap-2 text-sm">
                    <EntityImage
                      decorative
                      src={team?.logo}
                      name={team?.name ?? id}
                      size="xs"
                      kind="logo"
                    />
                    <span className={cn("flex-1", won ? "font-semibold" : "text-muted-foreground")}>
                      {team?.abbreviation ?? team?.name ?? id}
                    </span>
                    <span className={cn("tabular-nums", won && "font-semibold")}>
                      {game.completed || score !== null ? formatCount(score) : MISSING}
                    </span>
                  </span>
                );
              })}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
