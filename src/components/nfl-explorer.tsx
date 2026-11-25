"use client";
import { useState } from "react";
import type { NflTeam, PlayerSearchResult } from "@/lib/nfl-types";
import { useNflSearch } from "@/components/use-nfl-search";
import { PAGE_SIZE } from "@/components/nfl-ui";
import { NoData, PlayerTable } from "@/components/nfl-shared";
import { SeasonPicker } from "@/components/season-picker";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { FilterSelect, FilterSelectOption } from "@/components/ui/filter-select";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";

export function NflExplorer({
  initial,
  initialQuery = "",
  seasons,
  season,
  teams = [],
}: {
  initial: PlayerSearchResult;
  initialQuery?: string;
  seasons: number[];
  season?: number;
  teams?: NflTeam[];
}) {
  const [query, setQuery] = useState(initialQuery);
  const [position, setPosition] = useState("");
  const [team, setTeam] = useState("");
  const [offset, setOffset] = useState(0);
  const { result, loading, error, retry } = useNflSearch(
    { query, position, team, season, offset },
    initial,
  );
  return (
    <Card id="player-explorer" className="min-w-0">
      <CardContent className="flex flex-col gap-5">
        <div className="grid grid-cols-2 items-end gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1fr)_9rem_13rem_auto]">
          <FieldGroup className="contents">
            <Field className="col-span-2 lg:col-span-1">
              <FieldLabel htmlFor="player-search">Search players</FieldLabel>
              <Input
                id="player-search"
                type="search"
                placeholder="Player name…"
                maxLength={100}
                autoComplete="off"
                value={query}
                onValueChange={(value) => {
                  setQuery(value);
                  setOffset(0);
                }}
                aria-controls="player-results"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="position-filter">Position</FieldLabel>
              <FilterSelect
                id="position-filter"
                value={position}
                onValueChange={(value) => {
                  setPosition(value);
                  setOffset(0);
                }}
              >
                <FilterSelectOption value="">All positions</FilterSelectOption>
                {[
                  "QB",
                  "RB",
                  "FB",
                  "WR",
                  "TE",
                  "K",
                  "P",
                  "CB",
                  "DB",
                  "S",
                  "SAF",
                  "FS",
                  "SS",
                  "LB",
                  "ILB",
                  "OLB",
                  "MLB",
                  "DE",
                  "DT",
                  "DL",
                  "NT",
                  "EDGE",
                  "OL",
                  "OT",
                  "OG",
                  "T",
                  "G",
                  "C",
                  "LS",
                  "KR",
                  "PR",
                  "SPEC",
                ].map((p) => (
                  <FilterSelectOption key={p} value={p}>
                    {p}
                  </FilterSelectOption>
                ))}
              </FilterSelect>
            </Field>
            {teams.length > 1 && (
              <Field>
                <FieldLabel htmlFor="team-filter">Team</FieldLabel>
                <FilterSelect
                  id="team-filter"
                  value={team}
                  onValueChange={(value) => {
                    setTeam(value);
                    setOffset(0);
                  }}
                >
                  <FilterSelectOption value="">All teams</FilterSelectOption>
                  {[...teams]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((item) => (
                      <FilterSelectOption key={item.id} value={item.id}>
                        {item.name}
                      </FilterSelectOption>
                    ))}
                </FilterSelect>
              </Field>
            )}
          </FieldGroup>
          <div className="col-span-2 lg:col-span-1">
            <SeasonPicker pathname="/nfl/players" selected={season} seasons={seasons} />
          </div>
        </div>
        <div id="player-results" aria-busy={loading} className="min-h-72">
          {loading ? (
            <>
              <p role="status" className="sr-only">
                Searching players…
              </p>
              <Skeleton className="h-72 w-full" />
            </>
          ) : error ? (
            <Alert>
              <AlertTitle>Search is temporarily unavailable</AlertTitle>
              <AlertDescription>
                <p>Try again in a moment.</p>
                <Button variant="outline" onClick={retry}>
                  Retry search
                </Button>
              </AlertDescription>
            </Alert>
          ) : result?.players.length ? (
            <PlayerTable
              players={result.players}
              season={season ?? result.players[0].season}
              teams={teams}
            />
          ) : (
            <NoData title="No players found" detail="Try another name, position, or season." />
          )}
        </div>
      </CardContent>
      <CardFooter className="flex-wrap justify-between gap-4">
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {loading
            ? "Searching…"
            : result?.total
              ? `${offset + 1}–${offset + result.players.length} of ${result.total.toLocaleString("en-US")} players`
              : "No results"}
        </p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={offset === 0 || loading}
            onClick={() => setOffset((n) => Math.max(0, n - PAGE_SIZE))}
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!result?.hasMore || loading || offset >= 4000}
            onClick={() => setOffset((n) => n + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}
