import Link from "next/link";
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
import { SourceNotes } from "@/components/nfl-sources";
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
  return (
    <div className="flex flex-col gap-7">
      <Link
        href={`/games?season=${g.season}`}
        className="w-fit text-sm text-muted-foreground hover:text-foreground"
      >
        ← All games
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
                    className="flex flex-col items-start gap-4 hover:underline"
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
      <p className="text-xs text-muted-foreground">
        Available game records only. Missing box scores and plays are not
        inferred.
      </p>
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
            metrics={s.metrics}
            description="Team box score"
          />
        ))}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Player box score</h2>
          </CardTitle>
          <CardDescription>
            Imported appearances and game statistics
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {p.playerStats.length ? (
            p.playerStats.map(({ player, metrics }) => (
              <details key={player.id} className="rounded-lg border p-4">
                <summary className="font-medium">
                  {player.name}{" "}
                  <span className="text-muted-foreground">
                    · {player.position}
                  </span>
                </summary>
                <div className="mt-4 flex flex-col gap-4">
                  <Link
                    href={playerHref(player.id, g.season)}
                    className="w-fit text-sm underline underline-offset-4"
                  >
                    View player profile ↗
                  </Link>
                  <Metrics
                    metrics={relevantMetrics(metrics, player.position)}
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
      <Card>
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
              detail="Scoring-play records have not been imported for this game."
            />
          )}
        </CardContent>
      </Card>
      <SourceNotes sources={p.sources} />
    </div>
  );
}
