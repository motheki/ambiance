import { IntentLink as Link } from "@/components/intent-link";
import { SwitchPanel } from "@/components/nfl/switch-panel";
import { MetricChart } from "@/components/nfl/metric-chart";
import { GroupedStatTable } from "@/components/nfl/stat-table";
import { OutcomeChip } from "@/components/nfl/game-bits";
import type { Lookup } from "@/components/nfl/stat-columns";
import { Skeleton } from "@/components/ui/skeleton";
import { Panel } from "@/components/nfl/panel";
import { CfbEmpty } from "@/components/cfb-shared";
import { cfbGameHref } from "@/components/cfb-ui";
import { CfbTeamMark } from "@/components/college/team-mark";
import { CfbWeekLabel, SiteMark } from "@/components/college/game-bits";
import { cfbLookup } from "@/components/college/stat-columns";
import { playerColumns, VIEW_ICONS } from "@/components/cfb-player-profile";
import { formatCount } from "@/lib/format";
import type { CfbStats } from "@/lib/cfb/metrics";
import type { CfbScheduleGame } from "@/lib/cfb-types";

/**
 * `boxScore` is false when the game's box score is not published or could not
 * be read: the player's line is then unknown, which is not the same as DNP.
 */
export type GameLogEntry = {
  game: CfbScheduleGame;
  stats: CfbStats | null;
  boxScore: boolean;
};
type Row = { key: string; get: Lookup; entry: GameLogEntry };

/** One row per completed team game: the player's line, or "Did not play". */
export function CfbGameLog({
  entries,
  season,
  group,
  name,
}: {
  entries: GameLogEntry[];
  season: number;
  group: string | null;
  name: string;
}) {
  const rows: Row[] = entries.map((entry) => ({
    key: entry.game.gameId,
    get: cfbLookup(entry.stats),
    entry,
  }));
  const played = rows.filter((row) => row.entry.stats);
  const stats = playerColumns(
    group,
    played.map((row) => row.get),
  );
  return (
    <SwitchPanel
      id="games"
      title="Game log"
      meta={`${season} · ${played.length} played`}
      label="Game log view"
      info="Every completed team game, bowls and playoffs marked POST. A game whose box score lists no line for the player is shown as not played (DNP); a game without a published box score is marked No box. Opponent ranks are at kickoff."
      infoLabel="About the game log"
      views={[
        {
          id: "table",
          label: VIEW_ICONS.table,
          title: "Table",
          content: rows.length ? (
            <GroupedStatTable<Row>
              label={`${name} ${season} game log`}
              stats={stats}
              rows={rows}
              rowClassName={(row) => (row.entry.stats ? undefined : "text-muted-foreground")}
              lead={[
                {
                  key: "week",
                  header: "Week",
                  className: "w-14",
                  cell: (row) => (
                    <Link
                      href={cfbGameHref(row.key)}
                      transitionTypes={["nav-forward"]}
                      className="inline-flex min-h-8 items-center hover:underline"
                    >
                      <CfbWeekLabel
                        seasonType={row.entry.game.seasonType}
                        week={row.entry.game.week}
                      />
                    </Link>
                  ),
                },
                {
                  key: "opp",
                  header: "Opp",
                  cell: (row) => (
                    <span className="inline-flex max-w-48 items-center gap-1.5">
                      <SiteMark site={row.entry.game.site} />
                      <CfbTeamMark
                        team={{
                          teamId: row.entry.game.opponentId,
                          name: row.entry.game.opponent,
                          rank: row.entry.game.opponentRank,
                        }}
                        season={season}
                        linked={row.entry.game.opponentLinked}
                        className="min-w-0"
                      />
                    </span>
                  ),
                },
                {
                  key: "result",
                  header: "Result",
                  cell: (row) => (
                    <span className="inline-flex items-center gap-2">
                      {row.entry.game.result ? (
                        <Link
                          href={cfbGameHref(row.key)}
                          transitionTypes={["nav-forward"]}
                          className="inline-flex min-h-8 items-center gap-1.5 tabular-nums hover:underline"
                        >
                          <OutcomeChip outcome={row.entry.game.result} />
                          {formatCount(row.entry.game.pointsFor)}–
                          {formatCount(row.entry.game.pointsAgainst)}
                        </Link>
                      ) : (
                        "—"
                      )}
                      {!row.entry.stats &&
                        (row.entry.boxScore ? (
                          <abbr title="Did not play" className="text-xs no-underline">
                            DNP
                          </abbr>
                        ) : (
                          <abbr title="Box score unavailable" className="text-xs no-underline">
                            No box
                          </abbr>
                        ))}
                    </span>
                  ),
                },
              ]}
            />
          ) : (
            <CfbEmpty>No completed games yet</CfbEmpty>
          ),
        },
        {
          id: "chart",
          label: VIEW_ICONS.chart,
          title: "Chart",
          content: (
            <MetricChart
              label="Game log"
              series={stats.map(({ category, column }) => ({
                key: `${category.id}-${column.id}`,
                label: column.label,
                kind: column.kind,
                points: rows.map((row) => ({
                  label:
                    row.entry.game.seasonType === "postseason"
                      ? "Post"
                      : `W${row.entry.game.week ?? ""}`,
                  value: row.entry.stats ? column.value(row.get) : null,
                })),
              }))}
            />
          ),
        },
      ]}
    />
  );
}

export function CfbGameLogSkeleton() {
  return (
    <Panel id="games" title="Game log">
      <div aria-hidden="true" className="flex flex-col gap-1">
        {Array.from({ length: 6 }, (_, index) => (
          <Skeleton key={index} className="h-10 w-full" />
        ))}
      </div>
    </Panel>
  );
}
