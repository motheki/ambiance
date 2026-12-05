"use client";
import { useEffect, useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { Button } from "@/components/ui/button";
import { FilterSelect, FilterSelectOption } from "@/components/ui/filter-select";
import { Section } from "@/components/layout/section";
import { NoData } from "@/components/nfl-shared";
import { splitGames } from "@/components/nfl-order";
import { nflPlayoffRounds, type NflRound } from "@/components/nfl/playoffs";
import { ScoreTiles } from "@/components/nfl/score-tiles";
import { dayLabel, seasonWeeks, weekKey, weekName } from "@/components/nfl/weeks";

/** One week of one kind of game, with a compact week picker kept in the URL. */
function WeekBoard({
  id,
  title,
  noun,
  param,
  games,
  teams,
  rounds,
  fallback,
  requested,
}: {
  id: "upcoming" | "results";
  title: string;
  /** Names the picker's controls: "Upcoming week", "Next upcoming week". */
  noun: string;
  /** The query parameter that keeps the chosen week. */
  param: string;
  games: NflGame[];
  teams: NflTeam[];
  rounds: Map<number, NflRound> | null;
  /** The week shown when the address names none. */
  fallback: string;
  requested?: string;
}) {
  const control = useId();
  const weeks = seasonWeeks(games);
  const [selected, setSelected] = useState(
    requested && weeks.some((week) => week.key === requested) ? requested : fallback,
  );
  const index = weeks.findIndex((week) => week.key === selected);
  // Only a week the reader chose is written to the address; the default leaves it clean.
  useEffect(() => {
    const url = new URL(location.href);
    const current = url.searchParams.get(param);
    if (selected === fallback ? current === null : current === selected) return;
    if (selected === fallback) url.searchParams.delete(param);
    else url.searchParams.set(param, selected);
    history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [selected, fallback, param]);
  const shown = games
    .filter((game) => weekKey(game) === selected)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const days = new Map<string, NflGame[]>();
  for (const game of shown) {
    const day = game.date.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), game]);
  }
  return (
    <Section
      id={id}
      title={title}
      actions={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p role="status" className="text-xs text-muted-foreground tabular-nums">
            {shown.length} {shown.length === 1 ? "game" : "games"}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              className="size-9"
              aria-label={`Previous ${noun} week`}
              disabled={index <= 0}
              onClick={() => setSelected(weeks[index - 1].key)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <label htmlFor={control} className="sr-only">
              {noun[0].toUpperCase()}
              {noun.slice(1)} week
            </label>
            <FilterSelect
              id={control}
              value={selected}
              onValueChange={setSelected}
              className="min-h-9 w-52 py-1.5"
            >
              {weeks.map((item) => (
                <FilterSelectOption key={item.key} value={item.key}>
                  {weekName(item.type, item.week, rounds)}
                </FilterSelectOption>
              ))}
            </FilterSelect>
            <Button
              variant="outline"
              size="icon-sm"
              className="size-9"
              aria-label={`Next ${noun} week`}
              disabled={index < 0 || index >= weeks.length - 1}
              onClick={() => setSelected(weeks[index + 1].key)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
        </div>
      }
    >
      {[...days].map(([day, fixtures]) => (
        <section key={day} aria-label={dayLabel(day)} className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-muted-foreground">{dayLabel(day)}</h3>
          <ScoreTiles
            games={fixtures}
            teams={teams}
            detail={id === "upcoming" ? "time" : "result"}
          />
        </section>
      ))}
    </Section>
  );
}

/**
 * The season's games in two sections that never overlap: the games still to be
 * played, then the games with a result (or a past date and none). Each has its
 * own week picker, so a week in progress shows its remaining games in one and
 * its final scores in the other.
 */
export function NflGames({
  games,
  teams,
  asOfDate,
  initialWeek,
  initialUpcoming,
}: {
  games: NflGame[];
  teams: NflTeam[];
  asOfDate?: string;
  /** `?week=`: the results week, or the upcoming one when that week has no result yet. */
  initialWeek?: string;
  /** `?upcoming=`: the upcoming week. */
  initialUpcoming?: string;
}) {
  const { previous, upcoming, unresolved } = splitGames(games, asOfDate);
  const results = [...previous, ...unresolved];
  const rounds = nflPlayoffRounds(games);
  if (!games.length) return <NoData title="No games scheduled" detail="Try another season." />;
  const latest = previous[0] ?? unresolved[0];
  return (
    <>
      {upcoming.length > 0 && (
        <WeekBoard
          id="upcoming"
          title="Upcoming"
          noun="upcoming"
          param="upcoming"
          games={upcoming}
          teams={teams}
          rounds={rounds}
          fallback={weekKey(upcoming[0])}
          requested={initialUpcoming ?? initialWeek}
        />
      )}
      {results.length > 0 && (
        <WeekBoard
          id="results"
          title="Results"
          noun="results"
          param="week"
          games={results}
          teams={teams}
          rounds={rounds}
          fallback={weekKey(latest)}
          requested={initialWeek}
        />
      )}
    </>
  );
}
