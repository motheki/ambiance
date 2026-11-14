import { ProfileNavigation } from "@/components/profile-navigation";
import { IntentLink as Link } from "@/components/intent-link";
import { ArrowLeft } from "lucide-react";
import { advancedMetrics, orderMetrics } from "@/components/nfl-order";
import type { NflTeam, PlayerProfile } from "@/lib/nfl-types";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from "@/components/ui/card";
import {
  EntityAvatar,
  Metrics,
  Schedule,
  SeasonFallback,
} from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { NflTrends } from "@/components/nfl-trends";
import {
  careerSeries,
  playerGameSeries,
  playerMetrics,
} from "@/components/nfl-series";
import { teamStyle, teamHref, height, number } from "@/components/nfl-ui";
import {
  contextMetrics,
  relevantMetrics,
} from "@/lib/football/position-metrics";
export function NflPlayerProfile({
  profile,
  teams,
  asOfDate,
}: {
  profile: PlayerProfile;
  teams: NflTeam[];
  asOfDate?: string;
}) {
  const p = profile.player;
  const team = teams.find((candidate) => candidate.id === p.team);
  const background = contextMetrics(profile.metrics);
  const advanced = advancedMetrics(profile.metrics, p.position);
  const seasonDetail = orderMetrics(
    relevantMetrics(profile.metrics, p.position).filter(
      (metric) => !/^(?:ngs|pfr)_/.test(metric.category),
    ),
    p.position,
  );
  const recent = [...profile.games]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
  return (
    <div className="team-surface flex flex-col gap-7" style={teamStyle(team)}>
      <Link
        href={`/?season=${p.season}`}
        transitionTypes={["nav-back"]}
        className="inline-flex min-h-11 w-fit items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft aria-hidden="true" className="size-4" /> All players
      </Link>
      <ProfileNavigation
        sections={[
          { id: "overview", label: "Overview" },
          { id: "season", label: "Season statistics" },
          { id: "career", label: "Career" },
          { id: "games", label: "Recent games" },
        ]}
      />
      <SeasonFallback value={profile.seasonFallback} />
      <Card id="overview" className="profile-card">
        <CardHeader>
          <CardDescription>PLAYER PROFILE / {p.season}</CardDescription>
          <CardTitle>
            <div className="flex flex-wrap items-center gap-6 py-4">
              <EntityAvatar large name={p.name} src={p.headshot} />
              <div className="flex min-w-0 flex-col gap-4">
                <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">
                  {p.name}
                </h1>
                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant="secondary">
                    {p.position || "Position unavailable"}
                  </Badge>
                  {p.jersey !== null && <span>#{p.jersey}</span>}
                  {p.team ? (
                    <Link
                      href={teamHref(p.team, p.season)}
                      transitionTypes={["nav-forward"]}
                      className="inline-flex min-h-11 items-center underline underline-offset-4"
                    >
                      {team?.name ?? `Team ${p.team}`}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">
                      Team unavailable
                    </span>
                  )}
                  {p.status && <Badge variant="outline">{p.status}</Badge>}
                </div>
              </div>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-5 text-sm sm:grid-cols-4">
            {[
              ["Height", height(p.height)],
              ["Weight", p.weight === null ? null : `${number(p.weight)} lb`],
              ["College", p.college],
              ["Season", p.season],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className="mt-1 font-medium">{value ?? "—"}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <SeasonPicker
          pathname={`/players/${p.id}`}
          selected={p.season}
          seasons={profile.seasons}
        />
      </div>
      <Metrics
        metrics={orderMetrics(playerMetrics(p, profile.metrics), p.position)}
        title={`${p.season} at a glance`}
        description="Regular-season totals"
      />
      {advanced.length > 0 && (
        <Metrics
          title="Advanced statistics"
          description={`${p.season} regular season · Efficiency, tracking, and situational performance`}
          metrics={advanced}
        />
      )}
      <div className="grid gap-6 lg:grid-cols-2">
        <NflTrends
          title="Recent games"
          description="Last five appearances"
          series={playerGameSeries(profile, true)}
        />
        <NflTrends
          title="Season game log"
          description={`${p.season} appearances · PRE, REG, and POST labeled separately`}
          series={playerGameSeries(profile)}
        />
      </div>
      <section id="season">
        <Metrics
          title="Season detail"
          description={`Regular-season statistics for ${p.position || "this position"}`}
          metrics={seasonDetail}
        />
      </section>
      <section id="career" className="flex flex-col gap-6">
        <NflTrends
          title="Career, season by season"
          description="Regular-season totals by year"
          series={careerSeries(profile.seasonStats ?? [], p.position)}
        />
        <Metrics
          title="Career totals"
          description="Regular-season totals across available seasons"
          metrics={orderMetrics(
            relevantMetrics(profile.careerMetrics ?? [], p.position),
            p.position,
          )}
        />
      </section>
      <section id="games">
        <Schedule
          asOfDate={asOfDate}
          title="Recent appearances"
          games={recent}
          teams={teams}
        />
      </section>
      {background.length > 0 && (
        <Metrics
          title="Draft & combine"
          description="Career entry and testing context · Event years and units are shown separately from season performance"
          metrics={background}
        />
      )}
    </div>
  );
}
