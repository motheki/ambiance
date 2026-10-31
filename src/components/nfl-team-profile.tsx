import Link from "next/link";
import type { TeamProfile } from "@/lib/nfl-types";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import {
  EntityAvatar,
  Metrics,
  CoverageNote,
  PlayerTable,
  Schedule,
  NoData,
  SeasonFallback,
} from "@/components/nfl-shared";
import { NflTrends } from "@/components/nfl-trends";
import { SeasonPicker } from "@/components/season-picker";
import { teamStyle } from "@/components/nfl-ui";
import { metricSeries } from "@/components/nfl-series";
import { SourceNotes } from "@/components/nfl-sources";
export function NflTeamProfile({
  profile: p,
  seasons,
}: {
  profile: TeamProfile;
  seasons: number[];
}) {
  const finished = [...p.games]
    .filter((g) => g.completed && g.seasonType === "REG")
    .sort((a, b) => a.date.localeCompare(b.date));
  const scores = [
    {
      key: "scored",
      label: "Points scored",
      points: finished.map((g) => ({
        label: `W${g.week}`,
        value: g.homeTeam === p.team.id ? g.homeScore : g.awayScore,
      })),
    },
    {
      key: "allowed",
      label: "Points allowed",
      points: finished.map((g) => ({
        label: `W${g.week}`,
        value: g.homeTeam === p.team.id ? g.awayScore : g.homeScore,
      })),
    },
  ];
  return (
    <div className="team-surface flex flex-col gap-7" style={teamStyle(p.team)}>
      <Link
        href={`/teams?season=${p.season}`}
        className="w-fit text-sm text-muted-foreground hover:text-foreground"
      >
        ← All teams
      </Link>
      <SeasonFallback value={p.seasonFallback} />
      <Card className="profile-card">
        <CardHeader>
          <CardDescription>TEAM PROFILE / {p.season}</CardDescription>
          <CardTitle>
            <div className="flex flex-wrap items-center gap-6 py-6">
              <EntityAvatar large name={p.team.name} src={p.team.logo} />
              <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">
                {p.team.name}
              </h1>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">
            {[p.team.conference, p.team.division].filter(Boolean).join(" · ") ||
              "Division unavailable"}
          </p>
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <CoverageNote coverage={p.coverage} />
        <SeasonPicker
          pathname={`/teams/${p.team.id}`}
          selected={p.season}
          seasons={p.seasons ?? seasons}
        />
      </div>
      <Metrics
        metrics={p.metrics}
        title={`${p.season} season metrics`}
        description="Observed regular-season results"
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <NflTrends
          title="Game by game"
          description="Completed regular-season games · Available scores"
          series={scores}
        />
        <NflTrends
          title="Season history"
          description="Observed regular-season results · Partial history"
          series={metricSeries(
            [...(p.seasonHistory ?? [])]
              .sort((a, b) => a.season - b.season)
              .map((s) => ({ label: String(s.season), metrics: s.metrics })),
          )}
        />
      </div>
      <Schedule games={p.games} teams={[p.team]} />
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Roster</h2>
          </CardTitle>
          <CardDescription>
            {p.players.length} players with imported records · May be incomplete
          </CardDescription>
        </CardHeader>
        <CardContent>
          {p.players.length ? (
            <PlayerTable
              players={p.players}
              season={p.season}
              teams={[p.team]}
              caption={
                p.rosterStatsScope === "team"
                  ? "Season roster · Statistics with this team only"
                  : "Season roster · Full-season statistics across all teams"
              }
            />
          ) : (
            <NoData title="Roster unavailable" />
          )}
        </CardContent>
      </Card>
      <SourceNotes sources={p.sources} />
    </div>
  );
}
