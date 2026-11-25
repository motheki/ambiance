import { formatCfbStat } from "@/lib/format";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { sectionCrumbs } from "@/components/layout/nav-config";
import { IntentLink as Link } from "@/components/intent-link";
import { ProfileNavigation } from "@/components/profile-navigation";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { EntityAvatar, Metrics, NoData } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { StatSpider, type SpiderAxis } from "@/components/stat-spider";
import { height, number } from "@/components/nfl-ui";
import { CfbProvenance } from "@/components/cfb-shared";
import { cfbPlayerHref, cfbTeamHref, cfbTeamStyle } from "@/components/cfb-ui";
import {
  CFB_AXES,
  CFB_GROUP_LABELS,
  CFB_STAT_TABLES,
  type CfbAxisKey,
  type CfbGroup,
  type CfbStats,
} from "@/lib/cfb/metrics";
import type { CfbPlayerProfile } from "@/lib/cfb-types";

/** Stored percentile axes → chart axes. Unranked axes say why. */
export function spiderAxes(spider: CfbPlayerProfile["player"]["spider"]): SpiderAxis[] {
  return spider.flatMap((axis) => {
    const definition = CFB_AXES[axis.key as CfbAxisKey];
    if (!definition) return [];
    return [
      {
        key: axis.key,
        label: definition.label,
        short: definition.short,
        display: formatCfbStat(axis.value, definition.format),
        percentile: axis.percentile,
        note:
          axis.value === null
            ? "Not recorded"
            : axis.percentile === null
              ? (definition.minimum ?? "Too few peers to rank")
              : definition.higherIsBetter
                ? undefined
                : "Lower is better; the percentile is inverted",
      },
    ];
  });
}

function seasonMetrics(stats: CfbStats) {
  return CFB_STAT_TABLES.filter((table) => stats[table.key]).map((table) => ({
    table,
    metrics: table.columns.map((column) => {
      const display = formatCfbStat(column.value(stats), column.format);
      return {
        category: "",
        key: `${table.key}-${column.key}`,
        label: column.title,
        value: null,
        displayValue: display === "—" ? null : display,
      };
    }),
  }));
}

function Career({ profile }: { profile: CfbPlayerProfile }) {
  const seasons = [...profile.career].sort((a, b) => a.season - b.season);
  const tables = CFB_STAT_TABLES.filter((table) => seasons.some((entry) => entry.stats[table.key]));
  if (!tables.length)
    return (
      <NoData
        title="No career statistics"
        detail="This player has no box-score lines in the imported seasons."
      />
    );
  return (
    <div className="flex flex-col gap-8">
      {tables.map((table) => (
        <section
          key={table.key}
          aria-labelledby={`career-${table.key}`}
          className="flex flex-col gap-2"
        >
          <h3 id={`career-${table.key}`} className="font-medium">
            {table.label} by season
          </h3>
          <Table>
            <TableCaption>Imported seasons only · Oldest first</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Season</TableHead>
                <TableHead>Team</TableHead>
                <TableHead className="text-right">
                  <abbr title="Games with a box-score line">GP</abbr>
                </TableHead>
                {table.columns.map((column) => (
                  <TableHead key={column.key} className="text-right">
                    <abbr title={column.title}>{column.label}</abbr>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {seasons.map((entry) => (
                <TableRow key={entry.season}>
                  <TableCell>
                    <Link
                      href={cfbPlayerHref(profile.player.playerId, entry.season)}
                      transitionTypes={["nav-lateral"]}
                      aria-current={entry.season === profile.season ? "page" : undefined}
                      className="inline-flex min-h-11 items-center font-medium hover:underline aria-[current=page]:underline"
                    >
                      {entry.season}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link
                      href={cfbTeamHref(entry.teamId, entry.season)}
                      transitionTypes={["nav-forward"]}
                      className="inline-flex min-h-11 items-center hover:underline"
                    >
                      {entry.team}
                    </Link>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {entry.games ? entry.games : "—"}
                  </TableCell>
                  {table.columns.map((column) => (
                    <TableCell key={column.key} className="text-right tabular-nums">
                      {formatCfbStat(column.value(entry.stats), column.format)}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ))}
    </div>
  );
}

export function CfbPlayerProfile({ profile }: { profile: CfbPlayerProfile }) {
  const { player, season, team } = profile;
  const group = player.group as CfbGroup | null;
  const labels = group ? CFB_GROUP_LABELS[group] : undefined;
  const axes = spiderAxes(player.spider);
  const categories = seasonMetrics(player.stats);
  return (
    <div className="team-surface flex flex-col gap-7" style={cfbTeamStyle(team)}>
      <Breadcrumbs
        items={[
          ...sectionCrumbs("college", "players", season),
          ...(team ? [{ label: team.name, href: cfbTeamHref(team.teamId, season) }] : []),
          { label: player.name },
        ]}
      />
      <ProfileNavigation
        sections={[
          { id: "overview", label: "Overview" },
          { id: "percentiles", label: "Percentile profile" },
          { id: "season", label: "Season statistics" },
          { id: "career", label: "Career" },
        ]}
      />
      <Card id="overview" className="profile-card">
        <CardHeader>
          <CardDescription>COLLEGE PLAYER PROFILE / {season}</CardDescription>
          <CardTitle>
            <div className="flex flex-wrap items-center gap-6 py-4">
              <EntityAvatar large name={player.name} src={player.headshot} />
              <div className="flex min-w-0 flex-col gap-4">
                <h1 className="text-4xl font-semibold tracking-tight sm:text-6xl">{player.name}</h1>
                <div className="flex flex-wrap items-center gap-3 text-base font-normal">
                  <Badge variant="secondary">
                    {player.position ?? (labels ? labels.singular : "Position unavailable")}
                  </Badge>
                  {player.jersey !== null && <span>#{player.jersey}</span>}
                  <Link
                    href={cfbTeamHref(player.teamId, season)}
                    transitionTypes={["nav-forward"]}
                    className="inline-flex min-h-11 items-center underline underline-offset-4"
                  >
                    {player.team}
                  </Link>
                  {team && <Badge variant="outline">{team.conference}</Badge>}
                </div>
              </div>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-5 text-sm sm:grid-cols-4">
            {[
              ["Height", height(player.height)],
              ["Weight", player.weight === null ? null : `${number(player.weight)} lb`],
              ["Class", player.classYear],
              ["Hometown", player.hometown],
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
          pathname={`/college/players/${player.playerId}`}
          selected={season}
          seasons={profile.seasons}
        />
      </div>
      <section id="percentiles">
        {labels && axes.length ? (
          <StatSpider
            title="Percentile profile"
            description={`${season} · ${player.games} of ${player.teamGames} team games with a box-score line · ${player.peers} ${labels.plural} compared${player.groupInferred ? " · Position group inferred from production because the roster lists none" : ""}`}
            comparison={`FBS ${labels.plural}, ${season}`}
            axes={axes}
          />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>
                <h2>Percentile profile</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <NoData
                title="No percentile profile"
                detail={
                  labels
                    ? `Box scores record no statistics for ${labels.plural}.`
                    : "This player has no box-score statistics to compare this season."
                }
              />
            </CardContent>
          </Card>
        )}
      </section>
      <section id="season" aria-labelledby="season-heading" className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="season-heading" className="text-2xl font-semibold tracking-tight">
            {season} season statistics
          </h2>
          <p className="text-sm text-muted-foreground">
            Totals from the {player.games} games with an ESPN box-score line, bowls and playoffs
            included
          </p>
        </div>
        {categories.length ? (
          <div className="grid gap-6 lg:grid-cols-2">
            {categories.map(({ table, metrics }) => (
              <Metrics
                key={table.key}
                title={table.label}
                metrics={metrics}
                compact
                headingLevel={3}
              />
            ))}
          </div>
        ) : (
          <NoData
            title="No season statistics"
            detail="This player is on the roster but has no box-score line this season."
          />
        )}
      </section>
      <Card id="career">
        <CardHeader>
          <CardTitle>
            <h2>Career, season by season</h2>
          </CardTitle>
          <CardDescription>
            One row per imported season · A dash is an unrecorded statistic
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Career profile={profile} />
        </CardContent>
      </Card>
      <CfbProvenance retrievedAt={profile.retrievedAt}>
        Percentiles compare FBS players in the same position group and season; rate statistics
        require a minimum sample.
      </CfbProvenance>
    </div>
  );
}
