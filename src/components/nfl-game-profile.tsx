import Link from "next/link";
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
import { relevantMetrics } from "@/lib/football/position-metrics";
import {
  gameDate,
  gameStatus,
  teamName,
  teamHref,
  playerHref,
  number,
  teamStyle,
} from "@/components/nfl-ui";
export function NflGameProfile({ profile: p }: { profile: GameProfile }) {
  const g = p.game;
  const scoring = p.plays.filter((play) => play.scoringPlay);
  const periods = new Map<number | null, GameProfile["plays"]>();
  for (const play of p.plays) {
    const rows = periods.get(play.period) ?? [];
    rows.push(play);
    periods.set(play.period, rows);
  }
  const playerStats = [...p.playerStats].sort((a, b) =>
    comparePlayers(a.player, b.player),
  );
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
        {[
          { id: g.awayTeam, score: g.awayScore, side: "Away" },
          { id: g.homeTeam, score: g.homeScore, side: "Home" },
        ].map(({ id, score, side }) => {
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
      <div className="grid gap-6 lg:grid-cols-2">
        {p.teamStats.map((s) => (
          <Metrics
            key={s.teamId}
            title={teamName(s.teamId, p.teams)}
            metrics={orderMetrics(s.metrics)}
            description="Team box score"
          />
        ))}
      </div>
      <Card id="player-box-score">
        <CardHeader>
          <CardTitle>
            <h2>Player box score</h2>
          </CardTitle>
          <CardDescription>
            Game statistics, grouped by position
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {playerStats.length ? (
            playerStats.map(({ player, metrics }) => (
              <details key={player.id} className="rounded-lg border p-4">
                <summary className="min-h-11 cursor-pointer py-3 font-medium">
                  {player.name}{" "}
                  <span className="text-muted-foreground">
                    · {player.position}
                  </span>
                  {player.team && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {teamName(player.team, p.teams)}
                    </span>
                  )}
                </summary>
                <div className="mt-4 flex flex-col gap-4">
                  <Link
                    href={playerHref(player.id, g.season)}
                    transitionTypes={["nav-forward"]}
                    className="inline-flex min-h-11 w-fit items-center gap-2 text-sm underline underline-offset-4"
                  >
                    View player profile{" "}
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </Link>
                  <Metrics
                    metrics={orderMetrics(
                      relevantMetrics(metrics, player.position),
                    )}
                    title="Game statistics"
                    description={`Statistics for ${player.position || "this position"}`}
                  />
                </div>
              </details>
            ))
          ) : (
            <NoData title="Player box score unavailable" />
          )}
        </CardContent>
      </Card>
      <Card id="scoring-plays">
        <CardHeader>
          <CardTitle>
            <h2>Scoring plays</h2>
          </CardTitle>
          <CardDescription>Recorded scoring events</CardDescription>
        </CardHeader>
        <CardContent>
          {scoring.length ? (
            <ol className="flex flex-col gap-6">
              {scoring.map((play) => (
                <li key={play.id} className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {play.period === null
                      ? "Period unavailable"
                      : `Period ${play.period}`}{" "}
                    · {play.clock ?? "Clock unavailable"}
                  </p>
                  <p className="text-sm leading-relaxed">{play.text}</p>
                </li>
              ))}
            </ol>
          ) : (
            <NoData
              title="No scoring plays available"
              detail={
                g.completed
                  ? "Scoring events are unavailable for this game."
                  : "Scoring events will appear when game data is available."
              }
            />
          )}
        </CardContent>
      </Card>
      <Card id="play-by-play">
        <CardHeader>
          <CardTitle>
            <h2>Play-by-play</h2>
          </CardTitle>
          <CardDescription>
            {p.plays.length
              ? `${p.plays.length} plays · In game order`
              : "Every recorded play"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {p.plays.length ? (
            [...periods].map(([period, plays], index) => (
              <details
                key={period ?? "unknown"}
                open={index === 0}
                className="rounded-lg border px-4"
              >
                <summary className="min-h-11 cursor-pointer py-3 font-medium">
                  {period === null
                    ? "Other events"
                    : period > 4
                      ? `Overtime ${period - 4}`
                      : `Quarter ${period}`}
                  <span className="ml-2 text-sm text-muted-foreground">
                    {plays.length} plays
                  </span>
                </summary>
                <ol className="flex flex-col divide-y">
                  {plays.map((play) => (
                    <li
                      key={play.id}
                      className="flex flex-col gap-2 py-4 sm:flex-row sm:gap-5"
                    >
                      <div className="flex shrink-0 items-start gap-2 sm:w-28 sm:flex-col">
                        <span className="text-sm font-medium tabular-nums">
                          {play.clock ?? "—"}
                        </span>
                        {play.scoringPlay && (
                          <Badge variant="secondary">Scoring play</Badge>
                        )}
                      </div>
                      <p className="min-w-0 text-sm leading-relaxed">
                        {play.text}
                      </p>
                    </li>
                  ))}
                </ol>
              </details>
            ))
          ) : (
            <NoData
              title="Play-by-play unavailable"
              detail={
                g.completed
                  ? "No play-by-play records are available for this game."
                  : "Play-by-play will appear when game data is available."
              }
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
