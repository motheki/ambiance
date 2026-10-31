"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Search, Users } from "lucide-react";
import type { NflDataset } from "@/lib/nfl-types";
import { NflEntityImage } from "@/components/nfl-player-profile";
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
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function NflTeams({ dataset }: { dataset: NflDataset }) {
  return <TeamsSeason key={dataset.season} dataset={dataset} />;
}

function TeamsSeason({ dataset }: { dataset: NflDataset }) {
  const [query, setQuery] = useState("");
  const [conference, setConference] = useState("all");
  const [division, setDivision] = useState("all");
  const conferences = [
    ...new Set(
      dataset.teams.flatMap((team) =>
        team.conference ? [team.conference] : [],
      ),
    ),
  ].sort();
  const divisions = [
    ...new Set(
      dataset.teams.flatMap((team) => (team.division ? [team.division] : [])),
    ),
  ].sort();
  const teamSummaries = useMemo(
    () =>
      dataset.teams
        .map((team) => {
          const players = dataset.players
            .filter((player) => team.id !== null && player.team === team.id)
            .sort((a, b) => a.name.localeCompare(b.name));
          const games = dataset.games.filter(
            (game) =>
              game.season === dataset.season &&
              (game.homeTeam === team.id || game.awayTeam === team.id) &&
              game.homeScore !== null &&
              game.awayScore !== null,
          );
          let wins = 0;
          let losses = 0;
          let ties = 0;
          for (const game of games) {
            const own =
              game.homeTeam === team.id ? game.homeScore! : game.awayScore!;
            const other =
              game.homeTeam === team.id ? game.awayScore! : game.homeScore!;
            if (own > other) wins++;
            else if (own < other) losses++;
            else ties++;
          }
          return { team, players, games: games.length, wins, losses, ties };
        })
        .sort((a, b) =>
          (a.team.name ?? a.team.id ?? "").localeCompare(
            b.team.name ?? b.team.id ?? "",
          ),
        ),
    [dataset],
  );
  const visible = teamSummaries.filter(
    ({ team }) =>
      (conference === "all" || team.conference === conference) &&
      (division === "all" || team.division === division) &&
      `${team.name ?? ""} ${team.id ?? ""} ${team.division ?? ""}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );

  function reset() {
    setQuery("");
    setConference("all");
    setDivision("all");
  }

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-4 py-4 sm:py-8">
        <Badge variant="outline">NFL / {dataset.season} season</Badge>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          The teams behind the numbers.
        </h1>
        <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">
          Find a franchise, explore its players, and see its recorded results.
          Start with a conference or go straight to your team.
        </p>
      </header>
      <FieldSet>
        <FieldLegend className="sr-only">Filter teams</FieldLegend>
        <FieldGroup className="grid gap-4 md:grid-cols-3">
          <Field>
            <FieldLabel htmlFor="team-search">Find a team</FieldLabel>
            <InputGroup>
              <InputGroupInput
                id="team-search"
                type="search"
                placeholder="Name, abbreviation, or division…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
            </InputGroup>
          </Field>
          <Field>
            <FieldTitle id="conference-label">Conference</FieldTitle>
            <ToggleGroup
              aria-labelledby="conference-label"
              variant="outline"
              value={[conference]}
              onValueChange={(values) => setConference(values[0] ?? "all")}
              className="flex-wrap"
            >
              <ToggleGroupItem value="all">All</ToggleGroupItem>
              {conferences.map((item) => (
                <ToggleGroupItem key={item} value={item}>
                  {item}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
          <Field>
            <FieldLabel htmlFor="division-filter">Division</FieldLabel>
            <NativeSelect
              id="division-filter"
              value={division}
              onChange={(event) => setDivision(event.target.value)}
            >
              <NativeSelectOption value="all">All divisions</NativeSelectOption>
              {divisions.map((item) => (
                <NativeSelectOption key={item} value={item}>
                  {item}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
        </FieldGroup>
      </FieldSet>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p role="status" className="text-sm text-muted-foreground">
          {visible.length} of {dataset.teams.length} teams
        </p>
        <Link
          href={`/games?season=${dataset.season}`}
          className="inline-flex items-center gap-2 text-sm underline-offset-4 hover:underline"
        >
          Explore games
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
      {visible.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Users aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No teams found</EmptyTitle>
            <EmptyDescription>
              Try another name or clear your conference and division filters.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" onClick={reset}>
              Reset filters
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map(({ team, players, games, wins, losses, ties }) => (
            <Card key={team.id ?? team.name}>
              <CardHeader>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <NflEntityImage
                    src={team.logo}
                    name={team.name ?? team.id ?? "Team"}
                    className="size-16"
                  />
                  <Badge variant="outline">{team.id ?? "—"}</Badge>
                </div>
                <CardTitle>
                  <h2>{team.name ?? team.id ?? "Unnamed team"}</h2>
                </CardTitle>
                <CardDescription>
                  {team.conference ?? "Conference unavailable"} ·{" "}
                  {team.division ?? "Division unavailable"}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-5">
                <dl className="grid grid-cols-2 gap-4">
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Recorded W–L–T
                    </dt>
                    <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                      {games ? `${wins}–${losses}–${ties}` : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">
                      Players in snapshot
                    </dt>
                    <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
                      {players.length}
                    </dd>
                  </div>
                </dl>
                <div className="flex flex-col gap-2">
                  <h3 className="text-xs font-medium text-muted-foreground">
                    Player directory preview · A–Z
                  </h3>
                  {players.length ? (
                    <ul className="flex flex-col gap-2">
                      {players.slice(0, 3).map((player) => (
                        <li key={player.id}>
                          <Link
                            href={`/players/${encodeURIComponent(player.id)}?season=${dataset.season}`}
                            className="flex items-center justify-between gap-3 py-1 underline-offset-4 hover:underline"
                          >
                            <span>{player.name}</span>
                            <Badge variant="secondary">{player.position}</Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      No players listed for this team.
                    </p>
                  )}
                </div>
              </CardContent>
              <CardFooter>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {games} scored games in this snapshot, across all included
                  season types. Not official standings.
                </p>
              </CardFooter>
            </Card>
          ))}
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Roster coverage depends on the source; this is not necessarily a
        complete roster.{" "}
        <Link href="/sources" className="underline underline-offset-4">
          Check data coverage.
        </Link>
      </p>
    </div>
  );
}
