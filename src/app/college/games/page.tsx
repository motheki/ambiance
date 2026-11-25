import { getFootballToday } from "@/lib/nfl-server";
import { DataReveal } from "@/components/page-transition";
import { CfbNoSeason } from "@/components/cfb-empty";
import {
  CfbEmpty,
  CfbLoading,
  CfbProvenance,
  CfbUnavailable,
  param,
  readCfbSeason,
  type CfbPageProps,
} from "@/components/cfb-shared";
import { cfbWeekName, cfbWeekParam, parseCfbWeek } from "@/components/cfb-ui";
import { PageHeader } from "@/components/layout/page-header";
import { InfoTip } from "@/components/layout/info-tip";
import { SeasonPicker } from "@/components/season-picker";
import { CfbScoreTiles } from "@/components/college/score-tiles";
import { CfbWeekPicker } from "@/components/college/week-picker";
import { getCfbScoreboard, getCfbSeasons } from "@/lib/cfb-server";
import type { CfbGame } from "@/lib/cfb-types";

export const metadata = {
  title: "College games",
  description: "Every Division I college football game of a week, with scores and box scores.",
};
const title = "Games";

function dayLabel(date: string | null) {
  const value = new Date(date ?? "");
  return Number.isNaN(value.getTime())
    ? "Date unavailable"
    : value.toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
}

async function Content({ searchParams }: CfbPageProps) {
  const [season, query] = await Promise.all([
    readCfbSeason(searchParams, getFootballToday()),
    searchParams,
  ]);
  const week = parseCfbWeek(param(query.week, 8));
  const division = param(query.division, 3) === "fcs" ? "fcs" : "fbs";
  let board;
  let seasons: number[] = [];
  try {
    board = await getCfbScoreboard({ season, ...week, subdivision: division });
    if (!board) seasons = await getCfbSeasons();
  } catch {
    return <CfbUnavailable title={title} />;
  }
  if (!board)
    return (
      <CfbNoSeason title={title} pathname="/college/games" seasons={seasons} requested={season} />
    );
  const days = new Map<string, CfbGame[]>();
  for (const game of board.games) {
    const day = game.date?.slice(0, 10) ?? "";
    days.set(day, [...(days.get(day) ?? []), game]);
  }
  const finals = board.games.filter((game) => game.completed).length;
  return (
    <div data-testid="cfb-games-content" className="flex flex-col gap-4">
      <PageHeader
        title={title}
        meta={
          <>
            <span>{board.season} season</span>
            <InfoTip label="About scores">
              Updated daily; scores are not live. Dates and kickoff times in UTC. FBS shows every
              game with an FBS team, FCS every game with an FCS team.
            </InfoTip>
          </>
        }
        actions={
          <SeasonPicker pathname="/college/games" selected={board.season} seasons={board.seasons} />
        }
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CfbWeekPicker
          season={board.season}
          division={division}
          selected={cfbWeekParam(board.seasonType, board.week)}
          weeks={board.weeks.map((entry) => ({
            value: cfbWeekParam(entry.seasonType, entry.week),
            label: cfbWeekName(entry.seasonType, entry.week),
          }))}
        />
        <p role="status" className="text-xs text-muted-foreground tabular-nums">
          {board.games.length} {board.games.length === 1 ? "game" : "games"}
          {finals ? ` · ${finals} final` : ""}
        </p>
      </div>
      {[...days].map(([day, games]) => (
        <section key={day} aria-label={dayLabel(day)} className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold text-muted-foreground">{dayLabel(day)}</h2>
          <CfbScoreTiles games={games} detail="time" />
        </section>
      ))}
      {!board.games.length && <CfbEmpty>No games this week. Choose another week.</CfbEmpty>}
      <CfbProvenance retrievedAt={board.retrievedAt} />
    </div>
  );
}

export default function CollegeGamesPage(props: CfbPageProps) {
  return (
    <div data-testid="cfb-games-shell">
      <DataReveal fallback={<CfbLoading title="College games" />}>
        <Content {...props} />
      </DataReveal>
    </div>
  );
}
