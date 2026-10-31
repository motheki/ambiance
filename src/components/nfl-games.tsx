"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { NflDataset } from "@/lib/nfl-types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const PAGE_SIZE = 24;

export function NflGames({ dataset }: { dataset: NflDataset }) {
  return <GamesSeason key={dataset.season} dataset={dataset} />;
}

function GamesSeason({ dataset }: { dataset: NflDataset }) {
  const [week, setWeek] = useState("all");
  const [team, setTeam] = useState("all");
  const [status, setStatus] = useState("all");
  const [seasonType, setSeasonType] = useState("all");
  const [offset, setOffset] = useState(0);
  const seasonGames = useMemo(
    () =>
      dataset.games
        .filter((game) => game.season === dataset.season)
        .sort(
          (a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id),
        ),
    [dataset.games, dataset.season],
  );
  const weeks = [
    ...new Set(
      seasonGames
        .filter(
          (game) => seasonType === "all" || game.seasonType === seasonType,
        )
        .map((game) => game.week),
    ),
  ].sort((a, b) => a - b);
  const seasonTypes = [
    ...new Set(seasonGames.map((game) => game.seasonType)),
  ].sort();
  const teams = [
    ...new Set(seasonGames.flatMap((game) => [game.homeTeam, game.awayTeam])),
  ].sort();
  const names = new Map(dataset.teams.map((item) => [item.id, item.name]));
  const filtered = seasonGames.filter((game) => {
    const scored = game.homeScore !== null && game.awayScore !== null;
    return (
      (week === "all" || game.week === Number(week)) &&
      (team === "all" || game.homeTeam === team || game.awayTeam === team) &&
      (seasonType === "all" || game.seasonType === seasonType) &&
      (status === "all" || (status === "scored" ? scored : !scored))
    );
  });
  const visible = filtered.slice(offset, offset + PAGE_SIZE);
  const scoredCount = seasonGames.filter(
    (game) => game.homeScore !== null && game.awayScore !== null,
  ).length;

  function reset() {
    setWeek("all");
    setTeam("all");
    setStatus("all");
    setSeasonType("all");
    setOffset(0);
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-4 py-4 sm:py-8">
        <Badge variant="outline">NFL / {dataset.season} season</Badge>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          A season of matchups.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
          Explore the schedule and recorded scores. Find a week, follow a team,
          or catch up on the results in this snapshot.
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge variant="secondary">{seasonGames.length} games</Badge>
          <Badge variant="outline">{scoredCount} with scores</Badge>
        </div>
      </header>
      <FieldSet>
        <FieldLegend className="sr-only">Filter games</FieldLegend>
        <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1.5fr]">
          <Field>
            <FieldLabel htmlFor="game-type">Season type</FieldLabel>
            <NativeSelect
              id="game-type"
              value={seasonType}
              onChange={(event) => {
                setSeasonType(event.target.value);
                setWeek("all");
                setOffset(0);
              }}
            >
              <NativeSelectOption value="all">
                All season types
              </NativeSelectOption>
              {seasonTypes.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {item}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="game-week">Week</FieldLabel>
            <NativeSelect
              id="game-week"
              value={week}
              onChange={(event) => {
                setWeek(event.target.value);
                setOffset(0);
              }}
            >
              <NativeSelectOption value="all">All weeks</NativeSelectOption>
              {weeks.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  Week {item}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="game-team">Team</FieldLabel>
            <NativeSelect
              id="game-team"
              value={team}
              onChange={(event) => {
                setTeam(event.target.value);
                setOffset(0);
              }}
            >
              <NativeSelectOption value="all">All teams</NativeSelectOption>
              {teams.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {names.get(item) ?? item}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldTitle id="game-status-label">Score status</FieldTitle>
            <ToggleGroup
              aria-labelledby="game-status-label"
              value={[status]}
              variant="outline"
              className="flex-wrap"
              onValueChange={(values) => {
                setStatus(values[0] ?? "all");
                setOffset(0);
              }}
            >
              <ToggleGroupItem value="all">All</ToggleGroupItem>
              <ToggleGroupItem value="scored">Scored</ToggleGroupItem>
              <ToggleGroupItem value="unscored">Unscored</ToggleGroupItem>
            </ToggleGroup>
          </Field>
        </FieldGroup>
      </FieldSet>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-muted-foreground"
        >
          {filtered.length} matching games · most recent dates first
        </p>
        <Button
          variant="ghost"
          size="sm"
          onClick={reset}
          disabled={
            week === "all" &&
            team === "all" &&
            status === "all" &&
            seasonType === "all"
          }
        >
          Reset filters
        </Button>
      </div>
      {visible.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CalendarDays aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No games found</EmptyTitle>
            <EmptyDescription>
              There are no games for this combination in the selected season.
              Try another week or broaden your filters.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={reset}>
              Show all games
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((game) => {
            const scored = game.awayScore !== null && game.homeScore !== null;
            return (
              <Card key={game.id}>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardDescription>
                      Week {game.week} · {game.seasonType}
                    </CardDescription>
                    <Badge variant={scored ? "secondary" : "outline"}>
                      {scored ? "Score reported" : "Score unavailable"}
                    </Badge>
                  </div>
                  <CardTitle>
                    <h2>
                      <span className="sr-only">
                        {game.awayTeam} at {game.homeTeam},{" "}
                      </span>
                      {game.date ? (
                        <time dateTime={game.date}>
                          {game.date.slice(0, 10)}
                        </time>
                      ) : (
                        "Date unavailable"
                      )}
                    </h2>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <dl className="flex flex-col gap-5">
                    <div className="flex items-center justify-between gap-4">
                      <dt className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs text-muted-foreground">
                          Away · {game.awayTeam}
                        </span>
                        <span className="font-medium">
                          {names.get(game.awayTeam) ?? game.awayTeam}
                        </span>
                      </dt>
                      <dd className="text-3xl font-semibold tabular-nums">
                        {game.awayScore ?? "—"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <dt className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs text-muted-foreground">
                          Home · {game.homeTeam}
                        </span>
                        <span className="font-medium">
                          {names.get(game.homeTeam) ?? game.homeTeam}
                        </span>
                      </dt>
                      <dd className="text-3xl font-semibold tabular-nums">
                        {game.homeScore ?? "—"}
                      </dd>
                    </div>
                  </dl>
                </CardContent>
                <CardFooter>
                  <p className="text-xs text-muted-foreground">
                    {scored
                      ? "Recorded result · not a live score feed"
                      : "Score unavailable in this snapshot"}
                  </p>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {filtered.length
            ? `${offset + 1}–${Math.min(offset + PAGE_SIZE, filtered.length)} of ${filtered.length} games`
            : "0 games"}
        </p>
        <nav aria-label="Game results pages" className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            <ChevronLeft data-icon="inline-start" aria-hidden="true" />
            Previous
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={offset + PAGE_SIZE >= filtered.length}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
            <ChevronRight data-icon="inline-end" aria-hidden="true" />
          </Button>
        </nav>
      </div>
      <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
        Unscored means one or both scores are missing; it does not confirm a
        game is upcoming or in progress. Dates are shown as published by the
        source.{" "}
        <Link href="/sources" className="underline underline-offset-4">
          View sources and refresh times.
        </Link>
      </p>
    </div>
  );
}
