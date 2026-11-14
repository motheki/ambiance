"use client";
import { useState } from "react";
import { IntentLink as Link } from "@/components/intent-link";
import { ArrowUpRight, CalendarDays, Trophy } from "lucide-react";
import type { NflGame, NflTeam } from "@/lib/nfl-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  FilterSelect,
  FilterSelectOption,
} from "@/components/ui/filter-select";
import { EntityAvatar, NoData } from "@/components/nfl-shared";
import { gameDate, gameWeekLabel, number, teamName } from "@/components/nfl-ui";
import { defaultGameWeeks, splitGames } from "@/components/nfl-order";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

function GameGroup({
  title,
  games,
  teams,
  upcoming = false,
}: {
  title: string;
  games: NflGame[];
  teams: NflTeam[];
  upcoming?: boolean;
}) {
  const [offset, setOffset] = useState(0);
  const pageSize = 16;
  const teamById = new Map(teams.map((team) => [team.id, team]));
  const dates = new Map<string, NflGame[]>();
  for (const game of games.slice(offset, offset + pageSize)) {
    const date = game.date.slice(0, 10);
    const fixtures = dates.get(date) ?? [];
    fixtures.push(game);
    dates.set(date, fixtures);
  }
  return (
    <section aria-label={title} className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-semibold">{title}</h2>
        <p role="status" className="text-sm text-muted-foreground">
          {games.length} {games.length === 1 ? "game" : "games"}
        </p>
      </div>
      {[...dates].map(([date, fixtures]) => (
        <div key={date} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">
            {gameDate(date)}
          </h3>
          <div className="grid gap-3 lg:grid-cols-2">
            {fixtures.map((game) => {
              const status = game.completed
                ? "Final"
                : upcoming
                  ? "Scheduled"
                  : "Result pending";
              const scoreSummary = upcoming
                ? ""
                : ` · Away score: ${game.awayScore === null ? "unavailable" : number(game.awayScore)} · Home score: ${game.homeScore === null ? "unavailable" : number(game.homeScore)}`;
              return (
                <Link
                  key={game.id}
                  href={`/games/${encodeURIComponent(game.id)}`}
                  transitionTypes={["nav-forward"]}
                  aria-label={`${teamName(game.awayTeam, teams)} at ${teamName(game.homeTeam, teams)} · ${status}${scoreSummary} · ${upcoming ? "Game preview" : "Game details"}`}
                  className="flex flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{gameWeekLabel(game.seasonType, game.week)}</span>
                    <Badge variant="outline">{status}</Badge>
                  </div>
                  <div className="flex flex-col gap-2">
                    {[
                      {
                        id: game.awayTeam,
                        score: game.awayScore,
                        opponentScore: game.homeScore,
                        side: "Away",
                      },
                      {
                        id: game.homeTeam,
                        score: game.homeScore,
                        opponentScore: game.awayScore,
                        side: "Home",
                      },
                    ].map(({ id, score, opponentScore, side }) => {
                      const winner =
                        game.completed &&
                        score !== null &&
                        opponentScore !== null &&
                        score > opponentScore;
                      return (
                        <div key={side} className="flex items-center gap-3">
                          <EntityAvatar
                            name={teamName(id, teams)}
                            src={teamById.get(id)?.logo}
                          />
                          <div className="min-w-0 flex-1">
                            <p
                              className={
                                winner ? "font-semibold" : "font-medium"
                              }
                            >
                              {teamName(id, teams)}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {side}
                            </p>
                          </div>
                          {!upcoming && (
                            <span
                              aria-label={`${side} score: ${score === null ? "unavailable" : number(score)}`}
                              className={`text-2xl tabular-nums ${winner ? "font-bold" : "font-medium"}`}
                            >
                              {number(score)}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <span className="flex items-center justify-end gap-1 text-xs text-muted-foreground">
                    {upcoming ? "Game preview" : "Game details"}
                    <ArrowUpRight aria-hidden="true" className="size-3.5" />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
      {games.length > pageSize && (
        <nav
          aria-label={`${title} pagination`}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <p className="text-sm text-muted-foreground">
            {offset + 1}–{Math.min(offset + pageSize, games.length)} of{" "}
            {games.length}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={offset === 0}
              onClick={() =>
                setOffset((value) => Math.max(0, value - pageSize))
              }
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={offset + pageSize >= games.length}
              onClick={() => setOffset((value) => value + pageSize)}
            >
              Next
            </Button>
          </div>
        </nav>
      )}
    </section>
  );
}

export function NflGames({
  games,
  teams,
  asOfDate,
}: {
  games: NflGame[];
  teams: NflTeam[];
  asOfDate?: string;
}) {
  const allGroups = splitGames(games, asOfDate);
  const [view, setView] = useState<"scores" | "schedule">(() =>
    allGroups.previous.length || allGroups.unresolved.length
      ? "scores"
      : "schedule",
  );
  const [selections, setSelections] = useState(() =>
    defaultGameWeeks(games, asOfDate),
  );
  const { type, week } = selections[view];
  const [team, setTeam] = useState("");
  const candidates =
    view === "schedule"
      ? allGroups.upcoming
      : [...allGroups.previous, ...allGroups.unresolved];
  const weeks = [
    ...new Map(
      [...candidates]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((game) => [
          `${game.seasonType}:${game.week}`,
          { type: game.seasonType, week: String(game.week) },
        ]),
    ),
  ];
  const visible = candidates.filter(
    (game) =>
      (!week || game.week === Number(week)) &&
      (!type || game.seasonType === type) &&
      (!team || game.homeTeam === team || game.awayTeam === team),
  );
  const groups = splitGames(visible, asOfDate);
  const filterKey = `${view}:${type}:${week}:${team}`;
  const clearFilters = () => {
    setSelections((previous) => ({
      ...previous,
      [view]: { type: "", week: "" },
    }));
    setTeam("");
  };
  return (
    <div className="flex flex-col gap-6">
      <ToggleGroup
        aria-label="Games view"
        deselectable={false}
        variant="outline"
        value={[view]}
        onValueChange={(values) => {
          const next = values[0];
          if (next === "scores" || next === "schedule") setView(next);
        }}
      >
        <ToggleGroupItem value="scores">
          <Trophy aria-hidden="true" data-icon="inline-start" />
          Scores
        </ToggleGroupItem>
        <ToggleGroupItem value="schedule">
          <CalendarDays aria-hidden="true" data-icon="inline-start" />
          Schedule
        </ToggleGroupItem>
      </ToggleGroup>
      <FieldGroup className="grid gap-3 sm:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="game-week">Week</FieldLabel>
          <FilterSelect
            id="game-week"
            value={week ? `${type}:${week}` : ""}
            onValueChange={(value) => {
              const selection = weeks.find(([key]) => key === value)?.[1] ?? {
                type: "",
                week: "",
              };
              setSelections((previous) => ({ ...previous, [view]: selection }));
            }}
          >
            <FilterSelectOption value="">All weeks</FilterSelectOption>
            {weeks.map(([key, value]) => (
              <FilterSelectOption key={key} value={key}>
                {gameWeekLabel(value.type, Number(value.week))}
              </FilterSelectOption>
            ))}
          </FilterSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="game-team">Team</FieldLabel>
          <FilterSelect
            id="game-team"
            value={team}
            onValueChange={(value) => setTeam(value)}
          >
            <FilterSelectOption value="">All teams</FilterSelectOption>
            {[...teams]
              .sort((a, b) => a.name.localeCompare(b.name))
              .map((value) => (
                <FilterSelectOption key={value.id} value={value.id}>
                  {value.name}
                </FilterSelectOption>
              ))}
          </FilterSelect>
        </Field>
      </FieldGroup>
      {groups.upcoming.length > 0 && (
        <GameGroup
          key={`upcoming:${filterKey}`}
          title="Upcoming games"
          games={groups.upcoming}
          teams={teams}
          upcoming
        />
      )}
      {groups.previous.length > 0 && (
        <GameGroup
          key={`previous:${filterKey}`}
          title="Scores"
          games={groups.previous}
          teams={teams}
        />
      )}
      {groups.unresolved.length > 0 && (
        <GameGroup
          key={`unresolved:${filterKey}`}
          title="Results unavailable"
          games={groups.unresolved}
          teams={teams}
        />
      )}
      {visible.length === 0 && (
        <div className="flex flex-col items-center gap-3">
          <NoData
            title={
              view === "scores" ? "No scores found" : "No upcoming games found"
            }
            detail="Try another week, team, or season. Results appear after the daily refresh."
          />
          {(week || team) && (
            <Button variant="outline" onClick={clearFilters}>
              Show all {view === "scores" ? "scores" : "upcoming games"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
