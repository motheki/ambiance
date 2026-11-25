import { ProfileNavigation } from "@/components/profile-navigation";
import { PageHeader } from "@/components/layout/page-header";
import { sectionCrumbs } from "@/components/layout/nav-config";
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
    <div className="team-surface flex flex-col gap-6" style={teamStyle(p.team)}>
      <PageHeader
        breadcrumbs={[...sectionCrumbs("nfl", "teams", p.season), { label: p.team.name }]}
        title={p.team.name}
        media={<EntityAvatar large name={p.team.name} src={p.team.logo} size="lg" />}
        meta={
          <span>
            {[p.team.conference, p.team.division].filter(Boolean).join(" · ") ||
              "Division unavailable"}
          </span>
        }
        actions={
          <SeasonPicker
            pathname={`/nfl/teams/${p.team.id}`}
            selected={p.season}
            seasons={p.seasons ?? seasons}
          />
        }
      />
      <ProfileNavigation
        sections={[
          { id: "overview", label: "Overview" },
          { id: "trends", label: "Trends" },
          { id: "games", label: "Schedule" },
          { id: "roster", label: "Roster" },
        ]}
      />
      <SeasonFallback value={p.seasonFallback} />
      <BoxScoreCoverage coverage={p.coverage} />
      <section id="overview" aria-label="Overview">
        <Metrics
          metrics={orderMetrics(p.metrics)}
          title={`${p.season} season`}
          description="Regular season"
        />
      </section>
      <div id="trends" className="grid gap-6 lg:grid-cols-2">
        <NflTrends title="Game by game" description="Regular season" series={scores} />
        <NflTrends
          title="Season history"
          description="Regular season, by year"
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
          <CardDescription>{p.players.length} players</CardDescription>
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
