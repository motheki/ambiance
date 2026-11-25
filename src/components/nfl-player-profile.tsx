import { ProfileNavigation } from "@/components/profile-navigation";
import { IntentLink as Link } from "@/components/intent-link";
import { PageHeader } from "@/components/layout/page-header";
import { sectionCrumbs } from "@/components/layout/nav-config";
import { StatGrid } from "@/components/data/stat-grid";
import { advancedMetrics, orderMetrics } from "@/components/nfl-order";
import type { NflTeam, PlayerProfile } from "@/lib/nfl-types";
import { Badge } from "@/components/ui/badge";
import {
  BoxScoreCoverage,
  EntityAvatar,
  Metrics,
  Schedule,
  SeasonFallback,
} from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { NflTrends } from "@/components/nfl-trends";
import { careerSeries, playerGameSeries, playerMetrics } from "@/components/nfl-series";
import { teamStyle, teamHref, height } from "@/components/nfl-ui";
import { formatNumber, formatYear } from "@/lib/format";
import { contextMetrics, relevantMetrics } from "@/lib/football/position-metrics";
import { SPIDER_GROUPS, spiderAxes, type SpiderPeers } from "@/lib/football/spider";
import { StatSpider } from "@/components/stat-spider";
export function NflPlayerProfile({
  profile,
  teams,
  asOfDate,
  peers,
}: {
  profile: PlayerProfile;
  teams: NflTeam[];
  asOfDate?: string;
  /** Same-position distributions for the selected season; absent when unranked. */
  peers?: SpiderPeers | null;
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
  const spider = peers ? spiderAxes(p.summaryMetrics ?? [], peers) : [];
  const showSpider = spider.some((axis) => axis.display !== "—");
  return (
    <div className="team-surface flex flex-col gap-6" style={teamStyle(team)}>
      <PageHeader
        breadcrumbs={[...sectionCrumbs("nfl", "players", p.season), { label: p.name }]}
        title={p.name}
        media={<EntityAvatar large name={p.name} src={p.headshot} size="lg" />}
        meta={
          <>
            <Badge variant="secondary">{p.position || "Position unavailable"}</Badge>
            {p.jersey !== null && <span>#{p.jersey}</span>}
            {p.team ? (
              <Link
                href={teamHref(p.team, p.season)}
                transitionTypes={["nav-forward"]}
                className="font-medium text-foreground underline-offset-4 hover:underline"
              >
                {team?.name ?? `Team ${p.team}`}
              </Link>
            ) : (
              <span>Team unavailable</span>
            )}
            {p.status && <Badge variant="outline">{p.status}</Badge>}
          </>
        }
        actions={
          <SeasonPicker
            pathname={`/nfl/players/${p.id}`}
            selected={p.season}
            seasons={profile.seasons}
          />
        }
      />
      <ProfileNavigation
        sections={[
          { id: "overview", label: "Overview" },
          { id: "season", label: "Season" },
          { id: "career", label: "Career" },
          { id: "games", label: "Games" },
        ]}
      />
      <SeasonFallback value={profile.seasonFallback} />
      <BoxScoreCoverage coverage={profile.coverage} />
      <section
        id="overview"
        aria-label="Overview"
        className="team-surface profile-card flex flex-col gap-5 rounded-xl bg-card p-4 shadow-elevation-1 sm:p-5"
      >
        <StatGrid
          columns={4}
          items={[
            { label: "Height", value: height(p.height) ?? "—" },
            { label: "Weight", value: p.weight === null ? "—" : `${formatNumber(p.weight)} lb` },
            { label: "College", value: p.college ?? "—" },
            { label: "Season", value: formatYear(p.season) },
          ]}
        />
      </section>
      <Metrics
        metrics={orderMetrics(playerMetrics(p, profile.metrics), p.position)}
        title={`${p.season} at a glance`}
        description="Regular-season totals"
      />
      {advanced.length > 0 && (
        <Metrics
          title="Advanced statistics"
          description={`${p.season} regular season`}
          metrics={advanced}
        />
      )}
      {showSpider && peers && (
        <StatSpider
          title="Percentile profile"
          description={`Against ${peers.players} ${SPIDER_GROUPS[peers.group].label}, ${p.season} regular season`}
          comparison={`NFL ${SPIDER_GROUPS[peers.group].label}, ${p.season} regular season`}
          axes={spider}
        />
      )}
      <section id="season" aria-label="Season" className="flex flex-col gap-6">
        <NflTrends
          title="Season game log"
          description={`${p.season}, every appearance`}
          series={playerGameSeries(profile)}
        />
        <Metrics title="Season detail" description="Regular season" metrics={seasonDetail} />
      </section>
      <section id="career" aria-label="Career" className="flex flex-col gap-6">
        <NflTrends
          title="Career, season by season"
          description="Regular season"
          series={careerSeries(profile.seasonStats ?? [], p.position)}
        />
        <Metrics
          title="Career totals"
          description="Regular season, available seasons"
          metrics={orderMetrics(
            relevantMetrics(profile.careerMetrics ?? [], p.position),
            p.position,
          )}
        />
      </section>
      <section id="games">
        <Schedule
          asOfDate={asOfDate}
          title={`${p.season} games`}
          games={profile.games}
          teams={teams}
        />
      </section>
      {background.length > 0 && (
        <Metrics title="Draft & combine" description="Career entry" metrics={background} />
      )}
    </div>
  );
}
