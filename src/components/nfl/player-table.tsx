import { IntentLink as Link } from "@/components/intent-link";
import { EntityImage } from "@/components/data/entity-image";
import type { NflPlayer, NflTeam } from "@/lib/nfl-types";
import { playerHref } from "@/components/nfl-ui";
import { formatCount, formatStat } from "@/lib/format";
import { positionGroup } from "@/lib/football/position-metrics";
import { spiderGroup } from "@/lib/football/spider";
import { GroupedStatTable, type LeadColumn } from "@/components/nfl/stat-table";
import { TeamMark } from "@/components/nfl/team-mark";
import {
  keyStats,
  lineStats,
  playerLookup,
  recordedColumns,
  type Lookup,
} from "@/components/nfl/stat-columns";

/** Roster groups, finer than units so a cornerback is listed with the secondary. */
export const ROSTER_GROUPS = [
  { id: "QB", label: "Quarterbacks" },
  { id: "RB", label: "Running backs" },
  { id: "WR", label: "Wide receivers" },
  { id: "TE", label: "Tight ends" },
  { id: "OL", label: "Offensive line" },
  { id: "DL", label: "Defensive line" },
  { id: "LB", label: "Linebackers" },
  { id: "DB", label: "Defensive backs" },
  { id: "K", label: "Kickers" },
  { id: "P", label: "Punters" },
  { id: "LS", label: "Long snappers" },
  { id: "OTHER", label: "Other" },
] as const;
export type RosterGroupId = (typeof ROSTER_GROUPS)[number]["id"];
export function rosterGroup(position?: string | null): RosterGroupId {
  const group = spiderGroup(position) ?? positionGroup(position);
  return group && group !== "DEF" ? group : "OTHER";
}

type Row = { key: string; player: NflPlayer; get: Lookup };

/** "3,095 Pass yds · 29 Pass TD" for mixed-position lists. */
export function keyLine(player: NflPlayer, get: Lookup, count = 3) {
  return keyStats(player.position)
    .map(({ column }) => ({ column, value: column.value(get) }))
    .filter(({ value }) => value !== null && value !== 0)
    .slice(0, count)
    .map(({ column, value }) => `${formatStat(value, column.kind)} ${column.short}`)
    .join(" · ");
}

/**
 * Players with the statistics of their role. Given a position, the columns
 * are that position's stat line; for mixed lists a short key-stat summary.
 */
export function PlayerStatsTable({
  players,
  season,
  teams,
  position,
  label,
  showTeam = false,
  compact = false,
}: {
  /** Packs columns to the left instead of spreading them over the full width. */
  compact?: boolean;
  players: NflPlayer[];
  season: number;
  teams?: NflTeam[];
  /** A representative position whose stat line becomes the columns. */
  position?: string | null;
  label: string;
  showTeam?: boolean;
}) {
  const teamById = new Map((teams ?? []).map((team) => [team.id, team]));
  const rows: Row[] = players.map((player) => ({
    key: player.id,
    player,
    get: playerLookup(player),
  }));
  const stats = position
    ? recordedColumns(
        lineStats(position),
        rows.map((row) => row.get),
      )
    : [];
  const lead: LeadColumn<Row>[] = [
    {
      key: "player",
      header: "Player",
      className: "w-56 min-w-44 max-w-60",
      cell: ({ player }) => (
        <Link
          href={playerHref(player.id, season)}
          transitionTypes={["nav-forward"]}
          className="flex min-h-9 min-w-0 items-center gap-2 font-medium hover:underline"
        >
          <EntityImage
            decorative
            src={player.headshot}
            name={player.name}
            size="sm"
            kind="headshot"
          />
          <span className="truncate">{player.name}</span>
          {player.jersey !== null && (
            <span className="text-xs font-normal text-muted-foreground tabular-nums">
              {player.jersey}
            </span>
          )}
        </Link>
      ),
    },
    ...(showTeam
      ? [
          {
            key: "team",
            header: "Team",
            cell: ({ player }: Row) =>
              player.team ? (
                <TeamMark id={player.team} team={teamById.get(player.team)} season={season} />
              ) : (
                "—"
              ),
          },
        ]
      : []),
    {
      key: "pos",
      header: (
        <abbr title="Position" className="no-underline">
          Pos
        </abbr>
      ),
      cell: ({ player }) => <span className="text-muted-foreground">{player.position || "—"}</span>,
    },
    {
      key: "gp",
      header: (
        <abbr title="Games played" className="no-underline">
          GP
        </abbr>
      ),
      numeric: true,
      cell: ({ player }) => formatCount(player.games),
    },
    ...(position
      ? []
      : [
          {
            key: "key",
            header: "Key stats",
            className: "w-full text-muted-foreground",
            cell: ({ player, get }: Row) => keyLine(player, get) || "—",
          },
        ]),
  ];
  return (
    <GroupedStatTable<Row>
      label={label}
      lead={lead}
      stats={stats}
      rows={rows}
      className={compact ? "w-auto min-w-full lg:min-w-0" : undefined}
    />
  );
}
