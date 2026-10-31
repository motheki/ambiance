"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownWideNarrow,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Database,
  Info,
  Search,
  X,
} from "lucide-react";
import type { NflDataset, NflPlayer } from "@/lib/nfl-types";
import { useNflSearch } from "@/components/use-nfl-search";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const PAGE_SIZE = 25;
type Sort =
  "rating" | "passingYards" | "rushingYards" | "receivingYards" | "name";
const leaderStats = [
  { key: "passingYards", label: "Passing leader", unit: "passing yards" },
  { key: "rushingYards", label: "Rushing leader", unit: "rushing yards" },
  { key: "receivingYards", label: "Receiving leader", unit: "receiving yards" },
] as const;
const number = (value: number | null) =>
  value === null
    ? "—"
    : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
const playerHref = (player: NflPlayer, season: number) =>
  `/players/${encodeURIComponent(player.id)}?season=${season}`;

export function NflExplorer({ dataset }: { dataset: NflDataset }) {
  // Reset pagination and filters when a different season's dataset arrives.
  return <ExplorerSeason key={dataset.season} dataset={dataset} />;
}

function ExplorerSeason({ dataset }: { dataset: NflDataset }) {
  const router = useRouter();
  const [seasonPending, startSeasonTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [position, setPosition] = useState("all");
  const [team, setTeam] = useState("all");
  const [sort, setSort] = useState<Sort>("rating");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const options = useMemo(
    () => ({
      query: debouncedQuery,
      position,
      team,
      sort,
      limit: PAGE_SIZE,
      offset,
    }),
    [debouncedQuery, position, team, sort, offset],
  );
  const result = useNflSearch(dataset.players, options);
  const busy =
    result.loading || query.trim() !== debouncedQuery || seasonPending;
  const teams = useMemo(
    () =>
      [
        ...new Set(
          dataset.players.flatMap((player) =>
            player.team ? [player.team] : [],
          ),
        ),
      ].sort(),
    [dataset.players],
  );
  const positions = useMemo(
    () => [...new Set(dataset.players.map((player) => player.position))].sort(),
    [dataset.players],
  );
  const leaders = useMemo(
    () =>
      leaderStats.map((stat) => ({
        ...stat,
        player: dataset.players.reduce<NflPlayer | null>((best, player) => {
          const value = player[stat.key];
          return value !== null &&
            (best === null || value > (best[stat.key] ?? -Infinity))
            ? player
            : best;
        }, null),
      })),
    [dataset.players],
  );

  function resetFilters() {
    setQuery("");
    setDebouncedQuery("");
    setPosition("all");
    setTeam("all");
    setSort("rating");
    setOffset(0);
  }

  return (
    <div className="flex min-w-0 flex-col gap-10">
      <section
        aria-labelledby="explorer-title"
        className="nfl-hero flex flex-col items-center gap-5 py-6 text-center sm:py-12"
      >
        <Badge variant="outline">NFL / {dataset.season} season</Badge>
        <h1
          id="explorer-title"
          className="max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-6xl"
        >
          Every number has a story.
        </h1>
        <p className="max-w-xl text-base leading-relaxed text-pretty text-muted-foreground sm:text-lg">
          Find your player. Follow the numbers. Explore NFL stats, teams, and
          games with the sources in plain sight.
        </p>
        <FieldGroup className="max-w-2xl text-left">
          <Field>
            <FieldLabel htmlFor="player-search" className="sr-only">
              Search players by name, team, or position
            </FieldLabel>
            <InputGroup className="h-14">
              <InputGroupInput
                id="player-search"
                type="search"
                autoComplete="off"
                placeholder="Search a player, team, or position…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-describedby="search-help"
                aria-controls="player-results"
              />
              <InputGroupAddon>
                <Search aria-hidden="true" />
              </InputGroupAddon>
              {query && (
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    aria-label="Clear search"
                    size="icon-sm"
                    onClick={() => setQuery("")}
                  >
                    <X aria-hidden="true" />
                  </InputGroupButton>
                </InputGroupAddon>
              )}
            </InputGroup>
            <FieldDescription id="search-help">
              Search names, team abbreviations, or positions. No prompts or
              account needed.
            </FieldDescription>
          </Field>
        </FieldGroup>
        <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
          <span>{number(dataset.players.length)} players in this snapshot</span>
          <span>{number(dataset.teams.length)} teams</span>
          <span>
            Updated{" "}
            {dataset.updatedAt ? (
              <time dateTime={dataset.updatedAt}>
                {dataset.updatedAt.slice(0, 10)}
              </time>
            ) : (
              "—"
            )}
          </span>
          <Link href="/sources" className="underline underline-offset-4">
            View data sources
          </Link>
        </div>
      </section>

      <section aria-labelledby="leaders-title" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="leaders-title"
            className="text-xl font-semibold tracking-tight"
          >
            The season, at a glance
          </h2>
          <p className="text-sm text-muted-foreground">
            Leaders in the {dataset.season} dataset
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {leaders.map(({ key, label, unit, player }) => (
            <Card key={key}>
              <CardHeader>
                <CardDescription>{label}</CardDescription>
                <CardTitle>
                  {player ? (
                    <Link
                      href={playerHref(player, dataset.season)}
                      className="underline-offset-4 hover:underline"
                    >
                      {player.name}
                    </Link>
                  ) : (
                    "Not available"
                  )}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-4xl font-semibold tracking-tight tabular-nums">
                  {player ? number(player[key]) : "—"}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{unit}</p>
              </CardContent>
              <CardFooter className="justify-between gap-3">
                <span className="text-muted-foreground">
                  {player
                    ? `${player.team ?? "No team listed"} · ${player.position}`
                    : "No recorded stats"}
                </span>
                {player && (
                  <Link
                    href={playerHref(player, dataset.season)}
                    aria-label={`View ${player.name}'s profile`}
                  >
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                )}
              </CardFooter>
            </Card>
          ))}
        </div>
      </section>

      <section
        id="player-results"
        aria-labelledby="results-title"
        className="flex min-w-0 flex-col gap-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2
              id="results-title"
              className="text-xl font-semibold tracking-tight"
            >
              Player explorer
            </h2>
            <Badge variant="secondary">{dataset.season}</Badge>
          </div>
          <div role="status" className="text-xs text-muted-foreground">
            <Badge variant="outline">
              <Database data-icon="inline-start" aria-hidden="true" />
              {result.engine === "duckdb-wasm"
                ? "DuckDB local search"
                : result.engine === "fallback"
                  ? "Local search · fallback"
                  : "Starting local search…"}
            </Badge>
          </div>
        </div>
        <FieldSet>
          <FieldLegend className="sr-only">Filter and sort players</FieldLegend>
          <FieldGroup className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto]">
            <Field>
              <FieldTitle id="position-label">Position</FieldTitle>
              {positions.length <= 6 ? (
                <ToggleGroup
                  aria-labelledby="position-label"
                  variant="outline"
                  value={[position]}
                  onValueChange={(values) => {
                    setPosition(values[0] ?? "all");
                    setOffset(0);
                  }}
                  className="flex-wrap"
                >
                  <ToggleGroupItem value="all">All</ToggleGroupItem>
                  {positions.map((value) => (
                    <ToggleGroupItem key={value} value={value}>
                      {value}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              ) : (
                <NativeSelect
                  aria-labelledby="position-label"
                  value={position}
                  onChange={(event) => {
                    setPosition(event.target.value);
                    setOffset(0);
                  }}
                >
                  <NativeSelectOption value="all">
                    All positions
                  </NativeSelectOption>
                  {positions.map((value) => (
                    <NativeSelectOption key={value} value={value}>
                      {value}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </Field>
            <Field>
              <FieldLabel htmlFor="team-filter">Team</FieldLabel>
              <NativeSelect
                id="team-filter"
                value={team}
                onChange={(event) => {
                  setTeam(event.target.value);
                  setOffset(0);
                }}
              >
                <NativeSelectOption value="all">All teams</NativeSelectOption>
                {teams.map((value) => (
                  <NativeSelectOption key={value} value={value}>
                    {dataset.teams.find((item) => item.id === value)?.name ??
                      value}{" "}
                    ({value})
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="sort-filter">
                <ArrowDownWideNarrow className="size-4" aria-hidden="true" />
                Sort by
              </FieldLabel>
              <NativeSelect
                id="sort-filter"
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as Sort);
                  setOffset(0);
                }}
              >
                <NativeSelectOption value="rating">
                  Position-percentile rating
                </NativeSelectOption>
                <NativeSelectOption value="passingYards">
                  Passing yards
                </NativeSelectOption>
                <NativeSelectOption value="rushingYards">
                  Rushing yards
                </NativeSelectOption>
                <NativeSelectOption value="receivingYards">
                  Receiving yards
                </NativeSelectOption>
                <NativeSelectOption value="name">Name A–Z</NativeSelectOption>
              </NativeSelect>
            </Field>
            <Field>
              <FieldLabel htmlFor="season-filter">Season</FieldLabel>
              <NativeSelect
                id="season-filter"
                value={dataset.season}
                disabled={seasonPending}
                onChange={(event) =>
                  startSeasonTransition(() =>
                    router.push(
                      `/?season=${encodeURIComponent(event.target.value)}`,
                      { scroll: false },
                    ),
                  )
                }
              >
                {[...new Set([dataset.season, ...dataset.seasons])]
                  .sort((a, b) => b - a)
                  .map((season) => (
                    <NativeSelectOption key={season} value={season}>
                      {season}
                    </NativeSelectOption>
                  ))}
              </NativeSelect>
            </Field>
          </FieldGroup>
        </FieldSet>
        {result.error && (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>
              Local search is running in compatibility mode
            </AlertTitle>
            <AlertDescription>
              The DuckDB engine could not complete this search. The fallback
              keeps player search available in your browser.
            </AlertDescription>
          </Alert>
        )}
        <Card>
          <CardHeader>
            <CardTitle>Season statistics</CardTitle>
            <CardDescription>
              Regular-season totals, not projections. A dash (—) means the stat
              is unavailable.
            </CardDescription>
          </CardHeader>
          <CardContent className="min-w-0" aria-busy={busy}>
            {busy ? (
              <div
                className="flex flex-col gap-4 py-3"
                aria-label="Loading player results"
              >
                {Array.from({ length: 5 }, (_, index) => (
                  <Skeleton key={index} className="h-10 w-full" />
                ))}
              </div>
            ) : result.players.length === 0 ? (
              <Empty>
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Search aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>No players found</EmptyTitle>
                  <EmptyDescription>
                    Try a shorter name or broaden the team and position filters.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button variant="outline" onClick={resetFilters}>
                    Reset filters
                  </Button>
                </EmptyContent>
              </Empty>
            ) : (
              <Table>
                <TableCaption className="sr-only">
                  {dataset.season} player statistics. Rating is a position
                  percentile; higher values sort first except names.
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Player</TableHead>
                    <TableHead>Team</TableHead>
                    <TableHead>Position</TableHead>
                    <TableHead className="text-right">Games</TableHead>
                    <TableHead className="text-right">Pass yards</TableHead>
                    <TableHead className="text-right">Rush yards</TableHead>
                    <TableHead className="text-right">Rec. yards</TableHead>
                    <TableHead className="text-right">Rating*</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.players.slice(0, PAGE_SIZE).map((player) => (
                    <TableRow key={player.id}>
                      <TableCell>
                        <Link
                          href={playerHref(player, dataset.season)}
                          className="inline-block py-2 font-medium underline-offset-4 hover:underline"
                        >
                          {player.name}
                        </Link>
                      </TableCell>
                      <TableCell>{player.team ?? "—"}</TableCell>
                      <TableCell>
                        <Badge variant="secondary">{player.position}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {number(player.games)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {number(player.passingYards)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {number(player.rushingYards)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {number(player.receivingYards)}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {number(player.rating)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
          <CardFooter className="flex-wrap justify-between gap-3">
            <p
              role="status"
              aria-live="polite"
              className="text-sm text-muted-foreground"
            >
              {busy
                ? "Updating results…"
                : result.total === 0
                  ? "0 players"
                  : `${number(offset + 1)}–${number(Math.min(offset + PAGE_SIZE, result.total))} of ${number(result.total)} players`}
            </p>
            <nav
              aria-label="Player results pages"
              className="flex items-center gap-2"
            >
              <Button
                variant="outline"
                size="sm"
                disabled={busy || offset === 0}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              >
                <ChevronLeft data-icon="inline-start" aria-hidden="true" />
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || offset + PAGE_SIZE >= result.total}
                onClick={() => setOffset(offset + PAGE_SIZE)}
              >
                Next
                <ChevronRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            </nav>
          </CardFooter>
        </Card>
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          * Rating is a position-percentile comparison within this dataset, not
          an official NFL rating, expert ranking, or forecast.{" "}
          <Link
            href="/methodology"
            className="text-foreground underline underline-offset-4"
          >
            How it works
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
