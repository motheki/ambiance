import { ProfileNavigation } from "@/components/profile-navigation";
import { IntentLink as Link } from "@/components/intent-link";
import { ArrowLeft } from "lucide-react";
import { orderMetrics, orderPlayers } from "@/components/nfl-order";
import type { NflTeam, TeamProfile } from "@/lib/nfl-types";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import {
  BoxScoreCoverage,
  EntityAvatar,
  Metrics,
  PlayerTable,
  Schedule,
  NoData,
  SeasonFallback,
} from "@/components/nfl-shared";
import { NflTrends } from "@/components/nfl-trends";
import { SeasonPicker } from "@/components/season-picker";
import { teamStyle } from "@/components/nfl-ui";
import { metricSeries } from "@/components/nfl-series";
export function NflTeamProfile({
  profile: p,
  teams,
  seasons,
  asOfDate,
}: {
  profile: TeamProfile;
  teams: NflTeam[];
  seasons: number[];
  asOfDate?: string;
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
        transitionTypes={["nav-back"]}
        className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> All teams
      </Link>
      <ProfileNavigation
        sections={[
          { id: "overview", label: "Overview" },
          { id: "trends", label: "Trends & history" },
          { id: "games", label: "Schedule" },
          { id: "roster", label: "Roster" },
        ]}
      />
      <SeasonFallback value={p.seasonFallback} />
      <BoxScoreCoverage coverage={p.coverage} />
      <Card id="overview" className="profile-card">
        <CardHeader>
          <CardDescription>TEAM PROFILE / {p.season}</CardDescription>
          <CardTitle>
            <div className="flex flex-wrap items-center gap-6 py-6">
              <EntityAvatar large name={p.team.name} src={p.team.logo} />
              <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">{p.team.name}</h1>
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
        <SeasonPicker
          pathname={`/teams/${p.team.id}`}
          selected={p.season}
          seasons={p.seasons ?? seasons}
        />
      </div>
      <Metrics
        metrics={orderMetrics(p.metrics)}
        title={`${p.season} season metrics`}
        description="Regular-season results"
      />
      <div id="trends" className="grid gap-6 lg:grid-cols-2">
        <NflTrends
          title="Game by game"
          description="Completed regular-season games · Available scores"
          series={scores}
        />
        <NflTrends
          title="Season history"
          description="Regular-season results by year"
          series={metricSeries(
            [...(p.seasonHistory ?? [])]
              .sort((a, b) => a.season - b.season)
              .map((s) => ({ label: String(s.season), metrics: s.metrics })),
          )}
        />
      </div>
      <section id="games">
        <Schedule games={p.games} teams={teams} asOfDate={asOfDate} />
      </section>
      <Card id="roster">
        <CardHeader>
          <CardTitle>
            <h2>Roster</h2>
          </CardTitle>
          <CardDescription>
            {p.players.length} players · Grouped by position and season involvement
          </CardDescription>
        </CardHeader>
        <CardContent>
          {p.players.length ? (
            <PlayerTable
              players={orderPlayers(p.players)}
              season={p.season}
              teams={teams}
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
    </div>
  );
}
