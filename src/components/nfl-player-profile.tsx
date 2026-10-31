import Link from "next/link";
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
  CoverageNote,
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
import { SourceNotes } from "@/components/nfl-sources";
import {
  contextMetrics,
  relevantMetrics,
} from "@/lib/football/position-metrics";
export function NflPlayerProfile({
  profile,
  team,
}: {
  profile: PlayerProfile;
  team?: NflTeam | null;
}) {
  const p = profile.player;
  const background = contextMetrics(profile.metrics);
  const recent = [...profile.games]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 5);
  return (
    <div className="team-surface flex flex-col gap-7" style={teamStyle(team)}>
      <Link
        href={`/?season=${p.season}`}
        className="w-fit text-sm text-muted-foreground hover:text-foreground"
      >
        ← All players
      </Link>
      <SeasonFallback value={profile.seasonFallback} />
      <Card className="profile-card">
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
                      className="underline underline-offset-4"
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
        <CoverageNote coverage={profile.coverage} />
        <SeasonPicker
          pathname={`/players/${p.id}`}
          selected={p.season}
          seasons={profile.seasons}
        />
      </div>
      <Metrics
        metrics={playerMetrics(p, profile.metrics)}
        title={`${p.season} at a glance`}
        description="Observed regular-season totals"
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <NflTrends
          title="Recent games"
          description="Last five imported appearances · Missing values remain gaps"
          series={playerGameSeries(profile, true)}
        />
        <NflTrends
          title="Season game log"
          description={`${p.season} appearances · PRE, REG, and POST labeled separately`}
          series={playerGameSeries(profile)}
        />
      </div>
      <NflTrends
        title="Career, season by season"
        description="Available regular-season totals · Partial career coverage"
        series={careerSeries(profile.seasonStats ?? [], p.position)}
      />
      <Metrics
        title="Career totals"
        description="Observed regular-season totals · Not a complete career"
        metrics={relevantMetrics(profile.careerMetrics ?? [], p.position)}
      />
      <Metrics
        title="Season detail"
        description={`Statistics for ${p.position || "this position"} · Observed and source season totals are labeled separately.`}
        metrics={relevantMetrics(profile.metrics, p.position)}
      />
      <Schedule
        title="Recent appearances"
        games={recent}
        teams={team ? [team] : []}
      />
      {background.length > 0 && (
        <Metrics
          title="Draft & combine"
          description="Career entry and testing context · Event years and units are shown separately from season performance"
          metrics={background}
        />
      )}
      <SourceNotes sources={profile.sources} />
    </div>
  );
}
