"use client";
import { useState } from "react";
import Link from "next/link";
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
export function NflGames({
  games,
  teams,
}: {
  games: NflGame[];
  teams: NflTeam[];
}) {
  const [week, setWeek] = useState("");
  const [type, setType] = useState("");
  const [team, setTeam] = useState("");
  const [offset, setOffset] = useState(0);
  const types = [...new Set(games.map((g) => g.seasonType))];
  const weeks = [
    ...new Set(
      games.filter((g) => !type || g.seasonType === type).map((g) => g.week),
    ),
  ].sort((a, b) => a - b);
  const visible = [...games]
    .filter(
      (g) =>
        (!week || g.week === Number(week)) &&
        (!type || g.seasonType === type) &&
        (!team || g.homeTeam === team || g.awayTeam === team),
    )
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div className="flex flex-col gap-6">
      <FieldGroup className="grid gap-4 sm:grid-cols-3">
        <Field>
          <FieldLabel htmlFor="game-type">Season type</FieldLabel>
          <NativeSelect
            id="game-type"
            value={type}
            onChange={(e) => {
              setType(e.target.value);
              setWeek("");
              setOffset(0);
            }}
          >
            <NativeSelectOption value="">All types</NativeSelectOption>
            {types.map((t) => (
              <NativeSelectOption key={t} value={t}>
                {t}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="game-week">Week</FieldLabel>
          <NativeSelect
            id="game-week"
            value={week}
            onChange={(e) => {
              setWeek(e.target.value);
              setOffset(0);
            }}
          >
            <NativeSelectOption value="">All weeks</NativeSelectOption>
            {weeks.map((w) => (
              <NativeSelectOption key={w} value={w}>
                Week {w}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field>
          <FieldLabel htmlFor="game-team">Team</FieldLabel>
          <NativeSelect
            id="game-team"
            value={team}
            onChange={(e) => {
              setTeam(e.target.value);
              setOffset(0);
            }}
          >
            <NativeSelectOption value="">All teams</NativeSelectOption>
            {teams.map((t) => (
              <NativeSelectOption key={t.id} value={t.id}>
                {t.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </FieldGroup>
      {visible.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.slice(offset, offset + 24).map((g) => (
            <Card key={g.id}>
              <CardHeader>
                <CardDescription>{gameDate(g.date)} · UTC</CardDescription>
                <CardTitle>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2>
                      {g.seasonType} · Week {g.week}
                    </h2>
                    <Badge variant="outline">{gameStatus(g)}</Badge>
                  </div>
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                {[
                  [g.awayTeam, g.awayScore],
                  [g.homeTeam, g.homeScore],
                ].map(([id, score]) => (
                  <div key={id} className="flex items-center gap-3">
                    <EntityAvatar
                      name={teamName(String(id), teams)}
                      src={teams.find((t) => t.id === id)?.logo}
                    />
                    <Link
                      href={teamHref(String(id), g.season)}
                      className="min-w-0 flex-1 font-medium hover:underline"
                    >
                      {teamName(String(id), teams)}
                    </Link>
                    <span className="text-3xl font-semibold tabular-nums">
                      {number(score as number | null)}
                    </span>
                  </div>
                ))}
              </CardContent>
              <CardFooter>
                <Link
                  className="flex w-full justify-between"
                  href={`/games/${g.id}`}
                >
                  Game details <span aria-hidden="true">↗</span>
                </Link>
              </CardFooter>
            </Card>
          ))}
        </div>
      ) : (
        <NoData
          title="No games found"
          detail="Try a different week, team, or season."
        />
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p role="status" className="text-sm text-muted-foreground">
          {visible.length} games
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            disabled={offset === 0}
            onClick={() => setOffset((v) => v - 24)}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            disabled={offset + 24 >= visible.length}
            onClick={() => setOffset((v) => v + 24)}
          >
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
