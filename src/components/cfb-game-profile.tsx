import type { ReactNode } from "react";
import { IntentLink as Link } from "@/components/intent-link";
import { PageHeader } from "@/components/layout/page-header";
import { SectionBar } from "@/components/layout/section-bar";
import { sectionCrumbs } from "@/components/layout/nav-config";
import { EntityImage } from "@/components/data/entity-image";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Panel } from "@/components/nfl/panel";
import { SwitchPanel } from "@/components/nfl/switch-panel";
import { GroupedStatTable } from "@/components/nfl/stat-table";
import { kickoff } from "@/components/nfl/game-bits";
import { recordedColumns, type Lookup, type StatCategory } from "@/components/nfl/stat-columns";
import { CfbEmpty } from "@/components/cfb-shared";
import { INSIGHT_SECTIONS } from "@/components/game-insights-sections";
import { cfbLogo, cfbPlayerHref, cfbTeamHref, cfbWeekName } from "@/components/cfb-ui";
import { matchupStyle } from "@/components/nfl-ui";
import type { MatchupColors } from "@/lib/football/team-colors";
import { RankNumber } from "@/components/college/team-mark";
import { CFB_CATEGORIES, cfbLookup, cfbStat, sumStats } from "@/components/college/stat-columns";
import { formatCount, formatPercent, MISSING } from "@/lib/format";
import { ratio } from "@/lib/cfb/metrics";
import type {
  CfbBoxPlayer,
  CfbBoxSide,
  CfbGameProfile,
  CfbGameSide,
  CfbTeamBoxLine,
} from "@/lib/cfb-types";
import { cn } from "@/lib/utils";

const category = (id: string) => CFB_CATEGORIES.find((c) => c.id === id)!;
/** Box-score units and the column each table is sorted by. */
const UNITS: {
  unit: string;
  tables: { category: StatCategory; sort: string }[];
}[] = [
  {
    unit: "Offense",
    tables: [
      { category: category("passing"), sort: "passing.att" },
      { category: category("rushing"), sort: "rushing.yds" },
      { category: category("receiving"), sort: "receiving.yds" },
    ],
  },
  {
    unit: "Defense",
    tables: [{ category: category("defense"), sort: "defense.tackles" }],
  },
  {
    unit: "Special teams",
    tables: [
      { category: category("kicking"), sort: "kicking.fga" },
      { category: category("punting"), sort: "punting.punts" },
      { category: category("returns"), sort: "kickReturns.yds" },
    ],
  },
];

type BoxRow = { key: string; get: Lookup; player?: CfbBoxPlayer };

function TeamBox({ name, side, season }: { name: string; side: CfbBoxSide; season: number }) {
  const players: BoxRow[] = side.players.map((player) => ({
    key: player.playerId,
    player,
    get: cfbLookup(player.stats),
  }));
  const units = UNITS.map(({ unit, tables }) => ({
    unit,
    tables: tables
      .map(({ category, sort }) => {
        const sortColumn = cfbStat(sort).column;
        const listed = players
          .filter((row) =>
            category.columns.some((column) => {
              const value = column.value(row.get);
              return value !== null && value !== 0;
            }),
          )
          .sort(
            (a, b) =>
              (sortColumn.value(b.get) ?? -Infinity) - (sortColumn.value(a.get) ?? -Infinity),
          );
        const total = cfbLookup(sumStats(listed.map((row) => row.player?.stats)));
        return {
          category,
          listed,
          total,
          stats: recordedColumns(
            category.columns.map((column) => ({ category, column })),
            listed.map((row) => row.get),
          ),
        };
      })
      .filter((table) => table.listed.length > 0),
  })).filter((unit) => unit.tables.length > 0);
  if (!units.length) return <CfbEmpty>No player statistics recorded for {name}</CfbEmpty>;
  return (
    <div className="flex flex-col gap-5">
      {units.map(({ unit, tables }) => (
        <section key={unit} aria-label={`${name} ${unit}`} className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold">{unit}</h3>
          {/* Tables flow into two balanced columns, so a short table (one
              passer) doesn't leave a gap beside a long one. A unit with one
              table keeps the full width. */}
          <div className={cn("gap-x-8", tables.length > 1 && "xl:columns-2")}>
            {tables.map(({ category, listed, stats, total }) => (
              <GroupedStatTable<BoxRow>
                key={category.id}
                label={`${name} ${category.label.toLowerCase()}`}
                stats={stats}
                rows={listed}
                groupHeader={false}
                containerClassName="mb-3 break-inside-avoid last:mb-0"
                footer={listed.length > 1 ? [{ key: "team", get: total }] : undefined}
                lead={[
                  {
                    key: "player",
                    header: category.label,
                    className: "w-40 min-w-36",
                    cell: (row) =>
                      row.player ? (
                        <span className="inline-flex max-w-40 items-center gap-1.5">
                          {row.player.linked ? (
                            <Link
                              href={cfbPlayerHref(row.player.playerId, season)}
                              transitionTypes={["nav-forward"]}
                              className="inline-flex min-h-8 min-w-0 items-center hover:underline"
                            >
                              <span className="truncate font-medium">{row.player.name}</span>
                            </Link>
                          ) : (
                            <span className="truncate font-medium">{row.player.name}</span>
                          )}
                          <span className="text-xs text-muted-foreground">
                            {row.player.position}
                          </span>
                        </span>
                      ) : (
                        "Team"
                      ),
                  },
                ]}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

type Comparison = {
  label: string;
  away: number | null;
  home: number | null;
  awayText?: string;
  homeText?: string;
};
const seconds = (clock: string | null) => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(clock ?? "");
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};
const conversions = (made: number | null, tries: number | null) =>
  made === null || tries === null ? MISSING : `${made}/${tries}`;

export function comparisonRows(
  away: CfbTeamBoxLine | null,
  home: CfbTeamBoxLine | null,
): Comparison[] {
  const pick = (get: (line: CfbTeamBoxLine) => number | null) => ({
    away: away ? get(away) : null,
    home: home ? get(home) : null,
  });
  const rate = (made: keyof CfbTeamBoxLine, tries: keyof CfbTeamBoxLine) => {
    const value = (line: CfbTeamBoxLine | null) =>
      line ? ratio(line[made] as number | null, line[tries] as number | null, 100) : null;
    const text = (line: CfbTeamBoxLine | null) =>
      line
        ? `${conversions(line[made] as number | null, line[tries] as number | null)} · ${formatPercent(value(line))}`
        : MISSING;
    return {
      away: value(away),
      home: value(home),
      awayText: text(away),
      homeText: text(home),
    };
  };
  const rows: Comparison[] = [
    { label: "Total yards", ...pick((l) => l.totalYards) },
    { label: "Passing yards", ...pick((l) => l.passYards) },
    { label: "Rushing yards", ...pick((l) => l.rushYards) },
    { label: "First downs", ...pick((l) => l.firstDowns) },
    {
      label: "Third down",
      ...rate("thirdDownConversions", "thirdDownAttempts"),
    },
    {
      label: "Fourth down",
      ...rate("fourthDownConversions", "fourthDownAttempts"),
    },
    { label: "Turnovers", ...pick((l) => l.turnovers) },
    {
      label: "Penalties",
      ...pick((l) => l.penalties),
      awayText: away ? `${formatCount(away.penalties)}–${formatCount(away.penaltyYards)}` : MISSING,
      homeText: home ? `${formatCount(home.penalties)}–${formatCount(home.penaltyYards)}` : MISSING,
    },
    {
      label: "Possession",
      away: seconds(away?.possession ?? null),
      home: seconds(home?.possession ?? null),
      awayText: away?.possession ?? MISSING,
      homeText: home?.possession ?? MISSING,
    },
  ];
  return rows.filter((row) => row.away !== null || row.home !== null);
}

function shareWidth(a: number | null, b: number | null) {
  if (a === null || b === null || a < 0 || b < 0) return null;
  return a + b === 0 ? 50 : (a / (a + b)) * 100;
}

function ComparisonTable({ rows, away, home }: { rows: Comparison[]; away: string; home: string }) {
  return (
    <Table aria-label="Team comparison" stickyFirstColumn={false} className="table-fixed">
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="w-24">
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-(--away-chart)" />
              {away}
            </span>
          </TableHead>
          <TableHead scope="col" className="text-center">
            <span className="sr-only">Statistic</span>
          </TableHead>
          <TableHead scope="col" numeric className="w-24">
            <span className="inline-flex items-center gap-1.5">
              {home}
              <span aria-hidden="true" className="size-2 rounded-full bg-(--home-chart)" />
            </span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const share = shareWidth(row.away, row.home);
          return (
            <TableRow key={row.label} className="hover:bg-transparent">
              <TableCell className="font-medium tabular-nums">
                {row.awayText ?? formatCount(row.away)}
              </TableCell>
              <TableHead scope="row" className="h-12 px-2 py-1.5 font-normal text-foreground">
                <span className="flex flex-col items-center gap-1.5">
                  <span className="text-xs text-muted-foreground">{row.label}</span>
                  <span aria-hidden="true" className="flex h-1.5 w-full gap-0.5">
                    {share !== null && (
                      <>
                        <span
                          className="rounded-l-full bg-(--away-chart)"
                          style={{ width: `${share}%` }}
                        />
                        <span
                          className="rounded-r-full bg-(--home-chart)"
                          style={{ width: `${100 - share}%` }}
                        />
                      </>
                    )}
                  </span>
                </span>
              </TableHead>
              <TableCell numeric className="font-medium">
                {row.homeText ?? formatCount(row.home)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function sideName(side: CfbGameSide) {
  return side.abbreviation || side.name;
}

export function CfbGameProfile({
  profile,
  insights,
  colors,
}: {
  profile: CfbGameProfile;
  /** Chart colors for the two clubs; the neutral pair without them. */
  colors?: MatchupColors | null;
  /** Win probability and betting panels, streamed separately. */
  insights?: ReactNode;
}) {
  const { game, box, season } = profile;
  const sides = [
    { side: game.away, label: "Away", box: box?.away ?? null },
    { side: game.home, label: "Home", box: box?.home ?? null },
  ];
  const [away, home] = sides;
  const scored = game.away.points !== null && game.home.points !== null;
  const winner =
    game.completed && scored && game.away.points !== game.home.points
      ? game.away.points! > game.home.points!
        ? game.away.teamId
        : game.home.teamId
      : null;
  const joiner = game.neutral ? "vs" : "at";
  const comparison = comparisonRows(away.box?.totals ?? null, home.box?.totals ?? null);
  const status = game.completed ? "Final" : scored ? "In progress" : "Scheduled";
  const week = game.week === null ? null : cfbWeekName(game.seasonType, game.week);
  return (
    <div className="team-pair flex flex-col gap-4" style={matchupStyle(colors)}>
      <PageHeader
        breadcrumbs={[
          ...sectionCrumbs("college", "games", season),
          { label: `${sideName(game.away)} ${joiner} ${sideName(game.home)}` },
        ]}
        title={`${game.away.name} ${joiner} ${game.home.name}`}
        meta={
          <>
            {week && <span>{week}</span>}
            {game.date && <span>{kickoff(game.date)}</span>}
            {game.venue && <span>{game.venue}</span>}
            {game.neutral && <span>Neutral site</span>}
            {game.conferenceGame && <Badge variant="secondary">Conference</Badge>}
            {game.notes && <Badge variant="outline">{game.notes}</Badge>}
          </>
        }
      >
        <div
          id="score"
          className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 rounded-xl bg-card p-3 dotted-card sm:p-4"
        >
          {sides.map(({ side, label }, index) => {
            const body = (
              <>
                <EntityImage
                  src={side.logo ?? cfbLogo(side.teamId)}
                  name={side.name}
                  size="lg"
                  kind="logo"
                  decorative
                  priority
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-xs text-muted-foreground">{label}</span>
                  <span className="flex items-baseline gap-1 font-semibold sm:hidden">
                    <RankNumber rank={side.rank} />
                    {sideName(side)}
                  </span>
                  <span className="hidden items-baseline gap-1 font-semibold sm:flex">
                    <RankNumber rank={side.rank} />
                    <span className="truncate">{side.name}</span>
                  </span>
                </span>
              </>
            );
            const classes = cn(
              "flex min-w-0 flex-col items-center gap-1 rounded-lg text-center sm:flex-row sm:gap-3 sm:text-left",
              index === 1 && "col-start-3 row-start-1 sm:flex-row-reverse sm:text-right",
            );
            return side.linked ? (
              <Link
                key={side.teamId}
                href={cfbTeamHref(side.teamId, season)}
                transitionTypes={["nav-forward"]}
                className={cn(classes, "hover:underline")}
              >
                {body}
              </Link>
            ) : (
              <span key={side.teamId} className={classes}>
                {body}
              </span>
            );
          })}
          <div className="col-start-2 row-start-1 flex flex-col items-center gap-0.5 px-1">
            <p
              className="flex items-baseline gap-3 text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl"
              aria-label={`${game.away.name} ${game.away.points ?? "no score"}, ${game.home.name} ${game.home.points ?? "no score"}`}
            >
              <span
                className={cn(winner && winner !== game.away.teamId && "text-muted-foreground")}
              >
                {formatCount(game.away.points)}
              </span>
              <span aria-hidden="true" className="text-lg text-muted-foreground">
                –
              </span>
              <span
                className={cn(winner && winner !== game.home.teamId && "text-muted-foreground")}
              >
                {formatCount(game.home.points)}
              </span>
            </p>
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              {status}
            </p>
          </div>
        </div>
      </PageHeader>
      <SectionBar
        label="Game sections"
        sections={[
          { id: "team-stats", label: "Team stats" },
          ...(insights ? INSIGHT_SECTIONS : []),
          { id: "box-score", label: "Box score" },
        ]}
      />
      <Panel
        id="team-stats"
        title="Team stats"
        info="From the team box score. Bars show each team's share of the combined value."
        infoLabel="About team stats"
      >
        {comparison.length ? (
          <div className="grid gap-x-8 lg:grid-cols-2">
            {[
              comparison.slice(0, Math.ceil(comparison.length / 2)),
              comparison.slice(Math.ceil(comparison.length / 2)),
            ]
              .filter((rows) => rows.length > 0)
              .map((rows, index) => (
                <ComparisonTable
                  key={index}
                  rows={rows}
                  away={sideName(game.away)}
                  home={sideName(game.home)}
                />
              ))}
          </div>
        ) : (
          <CfbEmpty>
            {game.completed ? "No team box score published" : "Team stats appear after kickoff"}
          </CfbEmpty>
        )}
      </Panel>
      {insights}
      {box ? (
        <SwitchPanel
          id="box-score"
          title="Box score"
          label="Team"
          keepMounted
          info="Players with a recorded statistic in a category; team rows sum the players listed."
          infoLabel="About the box score"
          views={sides.map(({ side, box: line }) => ({
            id: side.teamId,
            label: (
              <>
                <EntityImage
                  decorative
                  src={side.logo ?? cfbLogo(side.teamId)}
                  name={side.name}
                  size="xs"
                  kind="logo"
                />
                {sideName(side)}
              </>
            ),
            title: side.name,
            content: line ? (
              <TeamBox name={side.name} side={line} season={season} />
            ) : (
              <CfbEmpty>No player statistics recorded for {side.name}</CfbEmpty>
            ),
          }))}
        />
      ) : (
        <Panel id="box-score" title="Box score">
          <CfbEmpty>
            {game.completed ? "No box score published for this game" : "Box score after kickoff"}
          </CfbEmpty>
        </Panel>
      )}
    </div>
  );
}
