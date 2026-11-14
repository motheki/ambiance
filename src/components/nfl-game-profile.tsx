import { IntentLink as Link } from "@/components/intent-link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { comparePlayers, orderMetrics } from "@/components/nfl-order";
import type { GameProfile } from "@/lib/nfl-types";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EntityAvatar, NoData, Metrics } from "@/components/nfl-shared";
import { GameComparison } from "@/components/nfl-game-comparison";
import { NflGamePlays } from "@/components/nfl-game-plays";
import {
  FOOTBALL_UNITS,
  footballUnit,
  relevantMetrics,
} from "@/lib/football/position-metrics";
import {
  gameDate,
  gameStatus,
  teamName,
  teamHref,
  playerHref,
  number,
  teamStyle,
} from "@/components/nfl-ui";
function GameRoster({
  rows,
  season,
  teamLabel,
}: {
  rows: GameProfile["playerStats"];
  season: number;
  teamLabel: string;
}) {
  const groups = FOOTBALL_UNITS.map((unit) => ({
    unit,
    players: rows.filter(
      ({ player }) => footballUnit(player.position) === unit,
    ),
  })).filter(({ players }) => players.length > 0);
  return groups.map(({ unit, players }) => (
    <section
      key={unit}
      aria-label={`${teamLabel} ${unit}`}
      className="flex flex-col gap-3"
    >
      <h4 className="font-medium">{unit}</h4>
      {players.map(({ player, metrics }) => (
        <details key={player.id} className="rounded-lg border p-3">
          <summary className="min-h-11 cursor-pointer font-medium">
            <span className="ml-2 inline-flex max-w-[calc(100%-2rem)] items-center gap-3 align-middle">
              <EntityAvatar
                decorative
                name={player.name}
                src={player.headshot}
              />
              <span className="min-w-0">
                <span className="block break-words">{player.name}</span>
                <span className="text-sm text-muted-foreground">
                  {player.position || "Position unavailable"}
                </span>
              </span>
            </span>
          </summary>
          <div className="mt-4 flex flex-col gap-4">
            <Link
              href={playerHref(player.id, season)}
              transitionTypes={["nav-forward"]}
              className="inline-flex min-h-11 w-fit items-center gap-2 text-sm underline underline-offset-4"
            >
              View player profile{" "}
              <ArrowUpRight aria-hidden="true" className="size-4" />
            </Link>
            <Metrics
              metrics={orderMetrics(
                relevantMetrics(metrics, player.position),
                player.position,
              )}
              title="Game statistics"
              headingLevel={5}
              description={`Statistics for ${player.position || "this position"}`}
              compact
            />
          </div>
        </details>
      ))}
    </section>
  ));
}

export function NflGameProfile({ profile: p }: { profile: GameProfile }) {
  const g = p.game;
  const sides = [
    { id: g.awayTeam, score: g.awayScore, side: "Away" },
    { id: g.homeTeam, score: g.homeScore, side: "Home" },
  ];
  // Game projections carry the player's team at game time, including trades.
  const playerStats = [...p.playerStats].sort((a, b) =>
    comparePlayers(a.player, b.player),
  );
  const playerGroups = sides.map(({ id, side }) => ({
    id,
    side,
    name: teamName(id, p.teams),
    team: p.teams.find((team) => team.id === id),
    rows: playerStats.filter(({ player }) => player.team === id),
  }));
  const unassigned = playerStats.filter(
    ({ player }) => !sides.some(({ id }) => id === player.team),
  );
  if (unassigned.length) {
    playerGroups.push({
      id: "unassigned",
      side: "Team unavailable",
      name: "Unassigned players",
      team: undefined,
      rows: unassigned,
    });
  }
  return (
    <div className="flex flex-col gap-7">
      <Link
        href={`/games?season=${g.season}`}
        transitionTypes={["nav-back"]}
        className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> All games
      </Link>
      <header className="flex flex-col items-center gap-3 py-5 text-center">
        <p className="text-xs tracking-widest text-muted-foreground uppercase">
          {g.season} / {g.seasonType} / Week {g.week}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl">
          {teamName(g.awayTeam, p.teams)} at {teamName(g.homeTeam, p.teams)}
        </h1>
        <p className="text-sm text-muted-foreground">
          {gameDate(g.date)} · UTC
        </p>
        <Badge variant="outline">{gameStatus(g)}</Badge>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:gap-6">
        {sides.map(({ id, score, side }) => {
          const team = p.teams.find((t) => t.id === id);
          return (
            <Card
              key={id}
              className="team-surface profile-card"
              style={teamStyle(team)}
            >
              <CardHeader>
                <CardDescription>{side}</CardDescription>
                <CardTitle>
                  <Link
                    href={teamHref(id, g.season)}
                    transitionTypes={["nav-forward"]}
                    className="flex min-h-11 flex-col items-start gap-4 hover:underline"
                  >
                    <EntityAvatar
                      decorative
                      name={teamName(id, p.teams)}
                      src={team?.logo}
                    />
                    <h2>{teamName(id, p.teams)}</h2>
                  </Link>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-6xl font-semibold tracking-tight tabular-nums sm:text-8xl">
                  {number(score)}
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>
      <nav aria-label="Game sections" className="flex flex-wrap gap-3">
        <Link
          href="#player-box-score"
          className="inline-flex min-h-11 items-center px-3 underline underline-offset-4"
        >
          Player statistics
        </Link>
        <Link
          href="#scoring-plays"
          className="inline-flex min-h-11 items-center px-3 underline underline-offset-4"
        >
          Scoring plays
        </Link>
        <Link
          href="#play-by-play"
          className="inline-flex min-h-11 items-center px-3 underline underline-offset-4"
        >
          Play-by-play
        </Link>
      </nav>
      <GameComparison
        profile={{
          game: { awayTeam: g.awayTeam, homeTeam: g.homeTeam },
          teams: p.teams.map(({ id, name, abbreviation, color }) => ({
            id,
            name,
            abbreviation,
            color,
          })),
          teamStats: p.teamStats,
        }}
      />
      <section
        aria-label="Team box scores"
        className="grid gap-6 lg:grid-cols-2"
      >
        {sides.map(({ id, side }) => (
          <Metrics
            key={id}
            title={teamName(id, p.teams)}
            metrics={orderMetrics(
              p.teamStats.find((stats) => stats.teamId === id)?.metrics ?? [],
            )}
            description={`${side} · Team box score`}
          />
        ))}
      </section>
      <section
        id="player-box-score"
        aria-labelledby="player-box-score-title"
        className="flex flex-col gap-4"
      >
        <div className="flex flex-col gap-2">
          <h2 id="player-box-score-title" className="text-xl font-semibold">
            Player box score
          </h2>
          <p className="text-sm text-muted-foreground">
            Game statistics by team and unit, ordered by position
          </p>
        </div>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {playerGroups.map(({ id, side, name, team, rows }) => (
            <Card
              key={id}
              role="region"
              aria-label={`${name} player statistics`}
              className="min-w-0"
            >
              <CardHeader>
                <CardDescription>{side}</CardDescription>
                <CardTitle>
                  <div className="flex items-center gap-3">
                    <EntityAvatar decorative name={name} src={team?.logo} />
                    <h3>{name}</h3>
                  </div>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                {rows.length ? (
                  <GameRoster rows={rows} season={g.season} teamLabel={name} />
                ) : (
                  <NoData
                    title="Player box score unavailable"
                    detail={`No player statistics are available for ${name} in this game.`}
                  />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </section>
      <NflGamePlays
        key={`${g.id}:${p.nextPlayCursor ?? "complete"}`}
        id={g.id}
        completed={g.completed}
        plays={p.plays}
        playCount={p.playCount}
        playDetailAvailable={p.playDetailAvailable}
        nextPlayCursor={p.nextPlayCursor}
      />
    </div>
  );
}
