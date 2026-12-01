"use client";
import { useEffect, useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { Button } from "@/components/ui/button";
import { FilterSelect, FilterSelectOption } from "@/components/ui/filter-select";
import { NoData } from "@/components/nfl-shared";
import { defaultGameWeeks } from "@/components/nfl-order";
import { ScoreTiles } from "@/components/nfl/score-tiles";
import { cn } from "@/lib/utils";

export type WeekKey = `${string}-${number}`;
const PHASE_ORDER: Record<string, number> = { PRE: 0, REG: 1, POST: 2 };

/** "Week 11"; preseason and playoff weeks say so, since week numbers restart. */
export function weekName(type: string, week: number) {
  if (type === "PRE") return `Preseason ${week}`;
  if (type === "POST") return `Playoffs ${week}`;
  return `Week ${week}`;
}

export function seasonWeeks(games: NflGame[]) {
  const weeks = new Map<string, { key: string; type: string; week: number; first: string }>();
  for (const game of games) {
    const key = `${game.seasonType}-${game.week}`;
    const entry = weeks.get(key);
    if (!entry || game.date < entry.first)
      weeks.set(key, {
        key,
        type: game.seasonType,
        week: game.week,
        first: game.date,
      });
  }
  return [...weeks.values()].sort(
    (a, b) =>
      (PHASE_ORDER[a.type] ?? 3) - (PHASE_ORDER[b.type] ?? 3) ||
      a.week - b.week ||
      a.first.localeCompare(b.first),
  );
}

/** The week with the latest results, or the next scheduled week before any are played. */
export function currentWeek(games: NflGame[], asOfDate?: string) {
  const { scores, schedule } = defaultGameWeeks(games, asOfDate);
  const pick = scores.week ? scores : schedule;
  return pick.week ? `${pick.type}-${pick.week}` : "";
}

function dayLabel(date: string) {
  const value = new Date(date);
  return Number.isNaN(value.getTime())
    ? "Date unavailable"
    : value.toLocaleDateString("en-US", {
        weekday: "long",
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      });
}

/** One week's scoreboard with a compact week picker; the week is kept in the URL. */
export function NflGames({
  games,
  teams,
  asOfDate,
  initialWeek,
}: {
  games: NflGame[];
  teams: NflTeam[];
  asOfDate?: string;
  initialWeek?: string;
}) {
  const id = useId();
  const weeks = seasonWeeks(games);
  const fallback = currentWeek(games, asOfDate) || weeks.at(-1)?.key || "";
  const [selected, setSelected] = useState(
    initialWeek && weeks.some((week) => week.key === initialWeek) ? initialWeek : fallback,
  );
  const index = weeks.findIndex((week) => week.key === selected);
  const week = weeks[index];
  useEffect(() => {
    if (!selected) return;
    const url = new URL(location.href);
    if (url.searchParams.get("week") === selected) return;
    url.searchParams.set("week", selected);
    history.replaceState(history.state, "", `${url.pathname}${url.search}`);
  }, [selected]);
  const shown = games
    .filter((game) => `${game.seasonType}-${game.week}` === selected)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  const days = new Map<string, NflGame[]>();
  for (const game of shown) {
    const day = game.date.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), game]);
  }
  const final = shown.filter((game) => game.completed).length;
  if (!weeks.length) return <NoData title="No games scheduled" detail="Try another season." />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="icon-sm"
            className="size-9"
            aria-label="Previous week"
            disabled={index <= 0}
            onClick={() => setSelected(weeks[index - 1].key)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <label htmlFor={id} className="sr-only">
            Week
          </label>
          <FilterSelect
            id={id}
            value={selected}
            onValueChange={setSelected}
            className="min-h-9 w-44 py-1.5"
          >
            {weeks.map((item) => (
              <FilterSelectOption key={item.key} value={item.key}>
                {weekName(item.type, item.week)}
              </FilterSelectOption>
            ))}
          </FilterSelect>
          <Button
            variant="outline"
            size="icon-sm"
            className="size-9"
            aria-label="Next week"
            disabled={index < 0 || index >= weeks.length - 1}
            onClick={() => setSelected(weeks[index + 1].key)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        {week && (
          <p role="status" className="text-xs text-muted-foreground tabular-nums">
            {shown.length} {shown.length === 1 ? "game" : "games"}
            {final ? ` · ${final} final` : ""}
          </p>
        )}
      </div>
      {[...days].map(([day, fixtures]) => (
        <section key={day} aria-label={dayLabel(day)} className="flex flex-col gap-2">
          <h2 className={cn("text-xs font-semibold text-muted-foreground")}>{dayLabel(day)}</h2>
          <ScoreTiles games={fixtures} teams={teams} detail="time" />
        </section>
      ))}
      {!shown.length && <NoData title="No games this week" detail="Choose another week." />}
    </div>
  );
}
