"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Trophy } from "lucide-react";
import type { NflGame, NflTeam } from "@/lib/nfl-types";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { EntityAvatar, NoData } from "@/components/nfl-shared";
import {
  gameDate,
  gameStatus,
  number,
  teamName,
  teamHref,
} from "@/components/nfl-ui";
import { splitGames } from "@/components/nfl-order";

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
  const pageSize = upcoming ? 6 : 12;
  const teamById = new Map(teams.map((team) => [team.id, team]));
  const Icon = upcoming ? CalendarDays : Trophy;
  return (
    <section aria-label={title} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Icon aria-hidden="true" className="size-5" />
          {title}
        </h2>
        <p role="status" className="text-sm text-muted-foreground">
          {games.length} games
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {games.slice(offset, offset + pageSize).map((game) => (
          <Card key={game.id}>
            <CardHeader>
              <CardDescription>{gameDate(game.date)} · UTC</CardDescription>
              <CardTitle>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3>
                    {game.seasonType} · Week {game.week}
                  </h3>
                  <Badge variant="outline">{gameStatus(game)}</Badge>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {[
                { id: game.awayTeam, score: game.awayScore },
                { id: game.homeTeam, score: game.homeScore },
              ].map(({ id, score }) => (
                <div key={id} className="flex items-center gap-3">
                  <EntityAvatar
                    name={teamName(id, teams)}
                    src={teamById.get(id)?.logo}
                  />
                  <Link
                    href={teamHref(id, game.season)}
                    transitionTypes={["nav-forward"]}
                    className="flex min-h-11 min-w-0 flex-1 items-center font-medium hover:underline"
                  >
                    {teamName(id, teams)}
                  </Link>
                  <span className="text-3xl font-semibold tabular-nums">
                    {number(score)}
                  </span>
                </div>
              ))}
            </CardContent>
            <CardFooter>
              <Link
                className="flex min-h-11 w-full items-center justify-between gap-2"
                href={`/games/${game.id}`}
                transitionTypes={["nav-forward"]}
              >
                {upcoming ? "Game preview" : "Game details"}
                <ArrowUpRight aria-hidden="true" className="size-4" />
              </Link>
            </CardFooter>
          </Card>
        ))}
      </div>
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
  const [week, setWeek] = useState("");
  const [type, setType] = useState("");
  const [team, setTeam] = useState("");
  const types = [...new Set(games.map((game) => game.seasonType))];
  const weeks = [
    ...new Set(
      games
        .filter((game) => !type || game.seasonType === type)
        .map((game) => game.week),
    ),
  ].sort((a, b) => a - b);
  const visible = games.filter(
    (game) =>
      (!week || game.week === Number(week)) &&
      (!type || game.seasonType === type) &&
      (!team || game.homeTeam === team || game.awayTeam === team),
  );
  const groups = splitGames(visible, asOfDate);
  const filterKey = `${type}:${week}:${team}`;
  return (
    <div className="flex flex-col gap-8">
      <FieldGroup className="grid gap-4 sm:grid-cols-3">
        {types.length > 1 && (
          <Field>
            <FieldLabel htmlFor="game-type">Season type</FieldLabel>
            <NativeSelect
              id="game-type"
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                setWeek("");
              }}
            >
              <NativeSelectOption value="">All types</NativeSelectOption>
              {types.map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {value}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
        {weeks.length > 1 && (
          <Field>
            <FieldLabel htmlFor="game-week">Week</FieldLabel>
            <NativeSelect
              id="game-week"
              value={week}
              onChange={(event) => setWeek(event.target.value)}
            >
              <NativeSelectOption value="">All weeks</NativeSelectOption>
              {weeks.map((value) => (
                <NativeSelectOption key={value} value={value}>
                  Week {value}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        )}
        {teams.length > 1 && (
          <Field>
            <FieldLabel htmlFor="game-team">Team</FieldLabel>
            <NativeSelect
              id="game-team"
              value={team}
              onChange={(event) => setTeam(event.target.value)}
            >
              <NativeSelectOption value="">All teams</NativeSelectOption>
              {[...teams]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((value) => (
                  <NativeSelectOption key={value.id} value={value.id}>
                    {value.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          </Field>
        )}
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
          title="Previous games"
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
        <NoData
          title="No games found"
          detail="Try a different week, team, or season."
        />
      )}
    </div>
  );
}
