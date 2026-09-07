"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp,
  Check,
  ChevronRight,
  Download,
  ListFilter,
  RotateCcw,
  Search,
  Sparkles,
  Undo2,
  Upload,
  Users,
} from "lucide-react";
import type {
  Board,
  BoardPlayer,
  DraftState,
  PickOwner,
} from "@/lib/board-types";
import { Draft } from "@/lib/draft";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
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
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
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
import { Separator } from "@/components/ui/separator";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PositionTag, fmt } from "./board-primitives";
import { ConfirmDialog, downloadBackup } from "./draft-recovery";
import { Freshness } from "./freshness";
import { PlayerDetails } from "./player-details";

type SortKey = "rank" | "name" | "ecr_tier" | "plan_points" | "market_rank";
const watched = (p: BoardPlayer) =>
  p.status !== "No designation reported" || p.warnings.length > 0;
export function DraftRoom({
  board,
  state,
  busy,
  persist,
  startNew,
}: {
  board: Board;
  state: DraftState;
  busy: boolean;
  persist: (state: DraftState) => void;
  startNew: () => void;
}) {
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query.trim().toLowerCase());
  const [position, setPosition] = useState("");
  const [view, setView] = useState("available");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({
    key: "rank",
    desc: false,
  });
  const [detail, setDetail] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState<
    "reset" | "new" | "restore" | null
  >(null);
  const [imported, setImported] = useState<DraftState | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const picked = useMemo(
    () => new Map(state.picks.map((p) => [p.id, p.owner])),
    [state.picks],
  );
  const playerMap = useMemo(
    () => new Map(board.players.map((p) => [p.id, p])),
    [board.players],
  );
  const mine = Draft.roster(state, board);
  const available = Draft.available(state, board);
  const recommendations = Draft.recommend(state, board).slice(0, 3);
  const missing = Draft.needs(mine, board.league);
  const next = Draft.nextPick(state, board);
  const complete =
    state.picks.length >= board.league.teams * board.league.rounds;
  const players = useMemo(
    () =>
      board.players
        .filter((p) => {
          const owner = picked.get(p.id);
          return (
            (!position || p.pos === position) &&
            (!deferredQuery ||
              `${p.name} ${p.team}`.toLowerCase().includes(deferredQuery)) &&
            (view === "all" ||
              (view === "available" && !owner) ||
              (view === "mine" && owner === "mine") ||
              (view === "taken" && !!owner) ||
              (view === "watch" && !owner && watched(p)))
          );
        })
        .sort((a, b) => {
          const av = a[sort.key],
            bv = b[sort.key];
          if (av == null) return bv == null ? a.rank - b.rank : 1;
          if (bv == null) return -1;
          const comparison =
            typeof av === "string" && typeof bv === "string"
              ? av.localeCompare(bv)
              : Number(av) - Number(bv);
          return (sort.desc ? -comparison : comparison) || a.rank - b.rank;
        }),
    [board.players, picked, position, deferredQuery, view, sort],
  );
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      const target = event.target;
      if (
        event.key === "/" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        target instanceof HTMLElement &&
        !target.closest(
          "input, select, textarea, [contenteditable], [role=dialog]",
        )
      ) {
        event.preventDefault();
        search.current?.focus();
      }
    };
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, []);
  function selectPlayer(player: BoardPlayer, owner: PickOwner) {
    try {
      setNotice("");
      persist(Draft.pick(state, board, player.id, owner));
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "This pick could not be applied.",
      );
    }
  }
  function actions(player: BoardPlayer) {
    const owner = picked.get(player.id);
    return owner ? (
      <Badge variant={owner === "mine" ? "default" : "secondary"}>
        <Check data-icon="inline-start" aria-hidden="true" />
        {owner === "mine" ? "Your team" : "Taken"}
      </Badge>
    ) : (
      <div className="flex items-center justify-end gap-1.5">
        <Button
          variant="outline"
          size="sm"
          disabled={busy || complete}
          onClick={() => selectPlayer(player, "taken")}
          aria-label={`Mark ${player.name} taken`}
        >
          Taken
        </Button>
        <Button
          size="sm"
          disabled={busy || complete || mine.length >= board.league.rounds}
          onClick={() => selectPlayer(player, "mine")}
          aria-label={`Draft ${player.name} to my team`}
        >
          Mine <span aria-hidden="true">+</span>
        </Button>
      </div>
    );
  }
  function sortColumn(key: SortKey) {
    setSort((current) => ({
      key,
      desc: current.key === key ? !current.desc : key === "plan_points",
    }));
  }
  async function restore(file?: File) {
    if (!file) return;
    try {
      if (file.size > 1_000_000)
        throw new Error(
          "Backup is too large. Select an original version-1 draft JSON file under 1 MB.",
        );
      setImported(Draft.importBackup(await file.text(), board));
      setConfirmation("restore");
      setNotice("");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Could not read this backup.",
      );
    } finally {
      if (fileInput.current) fileInput.current.value = "";
    }
  }
  function confirmAction() {
    if (busy) {
      setNotice("Wait for the current save and connection before continuing.");
      setConfirmation(null);
      return;
    }
    if (confirmation === "new") startNew();
    else {
      // Export the previous state before any destructive replacement is submitted.
      downloadBackup(state);
      if (confirmation === "reset") persist(Draft.initial(board));
      if (confirmation === "restore" && imported) {
        try {
          persist(Draft.validate(imported, board));
        } catch (error) {
          setNotice(
            error instanceof Error
              ? error.message
              : "Backup no longer matches this board.",
          );
        }
      }
    }
    setImported(null);
    setConfirmation(null);
  }
  const stats = [
    {
      label: "Overall pick",
      value: complete
        ? "Complete"
        : String(state.picks.length + 1).padStart(2, "0"),
      note: complete
        ? "Draft finished"
        : `Round ${Math.floor(state.picks.length / board.league.teams) + 1} of ${board.league.rounds}`,
    },
    {
      label: "Your next pick",
      value:
        next === state.picks.length + 1
          ? "On the clock"
          : (next ?? (state.seat ? "Complete" : "Set slot")),
      note: next
        ? `${Math.max(0, next - state.picks.length - 1)} picks away`
        : "Snake draft order",
    },
    {
      label: "Available players",
      value: available.length,
      note: `Of ${board.players.length} on the board`,
    },
    {
      label: "Your roster",
      value: `${mine.length} / ${board.league.rounds}`,
      note: `${Object.values(missing).reduce((a, b) => a + b, 0)} starting slots open`,
    },
  ];
  return (
    <div data-testid="draft-content" className="flex min-w-0 flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold tracking-tight">
            {board.season} PPR draft board
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {board.league.teams} teams · {board.league.qb} QB /{" "}
            {board.league.rb} RB / {board.league.wr} WR / {board.league.te} TE /{" "}
            {board.league.flex} FLEX · {board.league.bench} bench ·{" "}
            {board.league.kicker} K / {board.league.dst} DST
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <FieldGroup className="w-48 shrink-0">
            <Field orientation="horizontal" data-disabled={busy}>
              <FieldLabel htmlFor="draft-seat">Your slot</FieldLabel>
              <NativeSelect
                id="draft-seat"
                size="sm"
                disabled={busy}
                value={state.seat ?? ""}
                onChange={(e) =>
                  persist({ ...state, seat: Number(e.target.value) || null })
                }
              >
                <NativeSelectOption value="">Set slot</NativeSelectOption>
                {Array.from({ length: board.league.teams }, (_, i) => (
                  <NativeSelectOption key={i} value={i + 1}>
                    {i + 1}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </FieldGroup>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !state.picks.length}
            onClick={() => persist(Draft.undo(state))}
          >
            <Undo2 data-icon="inline-start" aria-hidden="true" />
            Undo pick
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => downloadBackup(state)}
          >
            <Download data-icon="inline-start" aria-hidden="true" />
            Save backup
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            <Upload data-icon="inline-start" aria-hidden="true" />
            Restore
          </Button>
          <input
            ref={fileInput}
            className="hidden"
            type="file"
            aria-label="Restore draft backup"
            accept="application/json,.json"
            onChange={(event) => void restore(event.target.files?.[0])}
          />
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => setConfirmation("reset")}
          >
            <RotateCcw data-icon="inline-start" aria-hidden="true" />
            Reset
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((stat, i) => (
          <Card
            key={stat.label}
            className={cn(
              "min-w-0 gap-3 py-5",
              i === 1 &&
                next === state.picks.length + 1 &&
                "border-primary/40 bg-primary/5",
            )}
          >
            <CardHeader className="px-4 sm:px-6">
              <CardTitle id={`draft-stat-${i}`}>
                <span className="text-xs font-medium text-muted-foreground">
                  {stat.label}
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 sm:px-6">
              {/* Keep the section's label/value paragraphs for existing draft consumers. */}
              <section aria-labelledby={`draft-stat-${i}`}>
                <p className="sr-only" aria-hidden="true">
                  {stat.label}
                </p>
                <p
                  className={cn(
                    "font-semibold tracking-tight tabular-nums",
                    typeof stat.value === "string" && stat.value.length > 8
                      ? "text-2xl"
                      : "text-3xl",
                    i === 1 && "text-primary",
                  )}
                >
                  {stat.value}
                </p>
              </section>
            </CardContent>
            <CardFooter className="px-4 sm:px-6">
              <CardDescription>{stat.note}</CardDescription>
            </CardFooter>
          </Card>
        ))}
      </div>
      <Freshness board={board} />
      {notice ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <p>{notice}</p>
            <Button variant="outline" size="sm" onClick={() => setNotice("")}>
              Dismiss
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <Card
          className="min-w-0 overflow-hidden"
          role="region"
          aria-labelledby="board-title"
        >
          <CardHeader>
            <CardTitle>
              <h2 id="board-title" className="flex items-center gap-2">
                <ListFilter className="text-primary" aria-hidden="true" />
                The big board
              </h2>
            </CardTitle>
            <CardAction>
              <Badge variant="secondary">{players.length} players</Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-5">
            <FieldGroup className="gap-4 sm:flex-row sm:items-end">
              <Field className="min-w-0 flex-1">
                <FieldLabel htmlFor="board-search" className="sr-only">
                  Search player or team
                </FieldLabel>
                <InputGroup>
                  <InputGroupInput
                    id="board-search"
                    ref={search}
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    aria-label="Search player or team"
                    placeholder="Search player or team…"
                  />
                  <InputGroupAddon>
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                  <InputGroupAddon align="inline-end">
                    <kbd>/</kbd>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
              <Field className="w-auto">
                <FieldLabel className="sr-only" htmlFor="board-view">
                  View
                </FieldLabel>
                <NativeSelect
                  id="board-view"
                  value={view}
                  onChange={(e) => setView(e.target.value)}
                >
                  <NativeSelectOption value="available">
                    Available
                  </NativeSelectOption>
                  <NativeSelectOption value="all">
                    All players
                  </NativeSelectOption>
                  <NativeSelectOption value="mine">My team</NativeSelectOption>
                  <NativeSelectOption value="taken">Taken</NativeSelectOption>
                  <NativeSelectOption value="watch">
                    Injury watch
                  </NativeSelectOption>
                </NativeSelect>
              </Field>
            </FieldGroup>
            <ToggleGroup
              variant="outline"
              size="sm"
              spacing={2}
              value={[position || "all"]}
              onValueChange={([value]) => {
                if (value) setPosition(value === "all" ? "" : value);
              }}
              className="flex max-w-full flex-wrap justify-start"
              role="group"
              aria-label="Filter by position"
            >
              {["all", "QB", "RB", "WR", "TE", "K", "DST"].map((pos) => (
                <ToggleGroupItem
                  key={pos}
                  value={pos}
                  role="button"
                  aria-checked={undefined}
                  aria-pressed={(position || "all") === pos}
                >
                  {pos === "all" ? "All positions" : pos}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </CardContent>
          <Separator />
          <CardContent
            className="max-h-[720px] overflow-auto px-0 [&>[data-slot=table-container]]:overflow-visible"
            tabIndex={0}
            role="region"
            aria-label="Scrollable player draft board"
          >
            <Table className="min-w-[710px] tabular-nums">
              <TableCaption className="sr-only">
                Ranked players. Sort columns or open a player’s details. Mark
                all league picks Taken and your picks Mine.
              </TableCaption>
              <TableHeader className="sticky top-0 z-10 bg-card">
                <TableRow>
                  {(
                    [
                      ["rank", "Board"],
                      ["name", "Player"],
                      ["ecr_tier", "Tier"],
                      ["plan_points", "Plan PPR"],
                      ["market_rank", "Market"],
                    ] as const
                  ).map(([key, label]) => (
                    <TableHead
                      key={key}
                      scope="col"
                      className="px-3 py-2 first:pl-6"
                      aria-sort={
                        sort.key === key
                          ? sort.desc
                            ? "descending"
                            : "ascending"
                          : "none"
                      }
                    >
                      <Button
                        variant="ghost"
                        size="sm"
                        className="-ml-2"
                        onClick={() => sortColumn(key)}
                        title={
                          key === "market_rank"
                            ? "Market order, not average draft position"
                            : key === "plan_points"
                              ? "Planning points: projected points scaled to a games allowance"
                              : `Sort by ${label}`
                        }
                      >
                        {label}
                        <ArrowDownUp
                          data-icon="inline-end"
                          aria-hidden="true"
                        />
                      </Button>
                    </TableHead>
                  ))}
                  <TableHead scope="col" className="px-3">
                    Status
                  </TableHead>
                  <TableHead scope="col" className="px-6 text-right">
                    Pick
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {players.map((p) => (
                  <TableRow
                    key={p.id}
                    className={cn(
                      picked.get(p.id) === "mine" && "bg-primary/5",
                    )}
                  >
                    <TableCell className="py-5 pl-6 pr-3 font-mono text-muted-foreground">
                      {String(p.rank).padStart(2, "0")}
                    </TableCell>
                    <TableCell className="px-3 py-5">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDetail(p.id)}
                        className="-ml-2 justify-start"
                        aria-label={`View ${p.name} details`}
                      >
                        {p.name}
                      </Button>
                      <div className="mt-2 flex items-center gap-2">
                        <PositionTag pos={p.pos} />
                        <span className="text-xs text-muted-foreground">
                          {p.team} · Bye {p.bye ?? "—"}
                        </span>
                        {p.rookie ? <Badge variant="secondary">R</Badge> : null}
                        {p.coach_changed ? (
                          <Badge variant="outline" title="New coaching staff">
                            ↗ staff
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-5 text-muted-foreground">
                      {p.ecr_tier ?? "—"}
                    </TableCell>
                    <TableCell className="px-3 py-5 font-medium">
                      {fmt(p.plan_points)}
                    </TableCell>
                    <TableCell className="px-3 py-5">
                      <div className="flex flex-col items-start gap-2">
                        <span className="text-muted-foreground">
                          {p.market_rank ?? "—"}
                        </span>
                        {p.market_edge != null && p.market_edge > 8 ? (
                          <Badge variant="secondary">
                            +{Math.round(p.market_edge)} value
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-40 px-3 py-5 whitespace-normal">
                      <div className="flex flex-col items-start gap-2">
                        <Badge
                          variant={watched(p) ? "secondary" : "outline"}
                          className="whitespace-normal"
                        >
                          {p.status === "No designation reported"
                            ? "No designation"
                            : p.status}
                        </Badge>
                        {p.warnings.length > 0 ? (
                          <Badge variant="outline">
                            {p.warnings.length} flag
                            {p.warnings.length === 1 ? "" : "s"}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="px-6 py-5 text-right">
                      {actions(p)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {players.length === 0 ? (
              <Empty className="py-16">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <Search aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>
                    <h3>No players in this view.</h3>
                  </EmptyTitle>
                  <EmptyDescription>
                    Try another position, a different name, or all players.
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setQuery("");
                      setPosition("");
                      setView("all");
                    }}
                  >
                    Clear filters
                  </Button>
                </EmptyContent>
              </Empty>
            ) : null}
          </CardContent>
          <Separator />
          <CardFooter>
            <CardDescription>
              Mark every league pick{" "}
              <span className="text-foreground">Taken</span>; use{" "}
              <span className="text-primary">Mine</span> for yours. Market is
              draft order, not actual ADP. Select a player for the full research
              profile.
            </CardDescription>
          </CardFooter>
        </Card>
        <aside
          className="grid gap-5 md:grid-cols-2 xl:grid-cols-1"
          aria-label="Draft assistant"
        >
          <Card className="min-w-0 overflow-hidden md:col-span-2 xl:col-span-1">
            <CardHeader>
              <Badge variant="secondary" className="w-fit">
                Roster-aware
              </Badge>
              <CardTitle>
                <h2 className="flex items-center gap-2">
                  <Sparkles className="text-primary" aria-hidden="true" />
                  Next for your roster
                </h2>
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-6">
              {recommendations.map((p, i) => (
                <div key={p.id} className="flex flex-col gap-3">
                  {i > 0 ? <Separator className="mb-3" /> : null}
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={i === 0 ? "default" : "outline"}>
                      {i === 0 ? "Top recommendation" : `Alternative ${i}`}
                    </Badge>
                    <span className="font-mono text-xs text-muted-foreground">
                      #{p.rank}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    className="-mx-2 h-auto justify-between py-2"
                    onClick={() => setDetail(p.id)}
                  >
                    <span className="min-w-0 whitespace-normal text-left">
                      {p.name}
                    </span>
                    <ChevronRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                  <div className="flex flex-wrap items-center gap-2">
                    <PositionTag pos={p.pos} />
                    <span className="text-xs text-muted-foreground">
                      {p.team} · Tier {p.ecr_tier ?? "—"}
                    </span>
                    <span className="ml-auto text-xs font-medium text-primary">
                      {fmt(p.plan_points)} PPR
                    </span>
                  </div>
                  {p.ecr_tier != null &&
                  available.filter(
                    (a) => a.pos === p.pos && a.ecr_tier === p.ecr_tier,
                  ).length === 1 ? (
                    <Alert role="note">
                      <AlertDescription>
                        Last available {p.pos} in this tier
                      </AlertDescription>
                    </Alert>
                  ) : null}
                  {watched(p) ? (
                    <Alert role="note">
                      <AlertDescription>
                        {p.status} {p.injury ?? ""}
                        {p.warnings.length ? " · Review flags" : ""}
                      </AlertDescription>
                    </Alert>
                  ) : null}
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {p.projection
                      ? `${fmt(p.projection.receptions)} projected catches · `
                      : ""}
                    {p.market_rank
                      ? `Market #${p.market_rank}`
                      : "No market order"}
                  </p>
                  {actions(p)}
                </div>
              ))}
              {recommendations.length === 0 ? (
                <Empty className="px-0 md:px-0">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Sparkles aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyDescription>
                      {mine.length >= board.league.rounds
                        ? "Your roster is full. Review your lineup below."
                        : "No eligible recommendations. Review remaining slots and the full board."}
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : null}
            </CardContent>
            <Separator />
            <CardFooter>
              <CardDescription>
                K/DST wait for final slots. Stash rules and roster needs guide
                picks; availability is uncertain. Manual picks can override
                these preferences.
              </CardDescription>
            </CardFooter>
          </Card>
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>
                <h2 className="flex items-center gap-2">
                  <Users className="text-primary" aria-hidden="true" />
                  Your lineup
                </h2>
              </CardTitle>
              <CardAction>
                <Badge variant="secondary">
                  {mine.length}/{board.league.rounds}
                </Badge>
              </CardAction>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              <div className="flex flex-wrap gap-2">
                {Object.entries(missing)
                  .filter(([, n]) => n > 0)
                  .map(([pos, n]) => (
                    <Badge key={pos} variant="outline">
                      {n} {pos} open
                    </Badge>
                  ))}
                {Object.values(missing).every((n) => n === 0) ? (
                  <Badge variant="secondary">All starting slots filled</Badge>
                ) : null}
              </div>
              {mine.length ? (
                <div className="flex flex-col gap-2">
                  {mine.map((p, i) => (
                    <div key={p.id} className="flex flex-col gap-2">
                      {i > 0 ? <Separator /> : null}
                      <div className="flex items-center justify-between gap-3">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="-ml-2 h-auto min-w-0 justify-start whitespace-normal py-2 text-left"
                          onClick={() => setDetail(p.id)}
                        >
                          {p.name}
                        </Button>
                        <PositionTag pos={p.pos} />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty className="border px-4 py-8 md:px-4 md:py-8">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <Users aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyDescription>
                      Your team starts with your first pick.
                      <br />
                      Choose <span className="text-primary">Mine</span> to add a
                      player.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </CardContent>
          </Card>
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>
                <h2>Recent picks</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              {state.picks.length ? (
                <ol className="flex flex-col gap-3">
                  {state.picks
                    .map((p, i) => ({ ...p, number: i + 1 }))
                    .slice(-6)
                    .reverse()
                    .map((p, i) => (
                      <li key={p.id} className="flex flex-col gap-3">
                        {i > 0 ? <Separator /> : null}
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-muted-foreground">
                            {String(p.number).padStart(2, "0")}
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-auto min-w-0 flex-1 justify-start whitespace-normal py-2 text-left"
                            onClick={() => setDetail(p.id)}
                          >
                            {playerMap.get(p.id)?.name ?? "Unknown player"}
                          </Button>
                          <Badge
                            variant={
                              p.owner === "mine" ? "default" : "secondary"
                            }
                          >
                            {p.owner === "mine" ? "MINE" : "TAKEN"}
                          </Badge>
                        </div>
                      </li>
                    ))}
                </ol>
              ) : (
                <Empty className="px-0 py-4 md:px-0 md:py-4">
                  <EmptyHeader>
                    <EmptyDescription>
                      The room is quiet. No picks recorded yet.
                    </EmptyDescription>
                  </EmptyHeader>
                </Empty>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <p>
          Draft state lives in MotherDuck. Only your private access key stays in
          this browser. Export a backup before switching devices.
        </p>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => setConfirmation("new")}
        >
          Start new draft
        </Button>
      </div>
      <PlayerDetails
        board={board}
        player={detail ? (playerMap.get(detail) ?? null) : null}
        onClose={() => setDetail(null)}
      />
      <ConfirmDialog
        open={confirmation !== null}
        title={
          confirmation === "restore"
            ? "Restore this draft backup?"
            : confirmation === "new"
              ? "Start a new private draft?"
              : "Reset every pick?"
        }
        description={
          confirmation === "restore"
            ? `Validated version-1 backup: ${imported?.picks.length ?? 0} picks. Your current state will be downloaded as a backup before replacement. Only a successful server save changes the draft.`
            : confirmation === "new"
              ? "Switch to an empty draft with a new private key. The old key is archived in this browser and the old database draft is retained. Export a backup before continuing."
              : "All picks and your slot will be cleared. A backup of the current draft will download first. Failed saves leave the previous draft unchanged."
        }
        confirmLabel={
          confirmation === "restore"
            ? "Back up & restore"
            : confirmation === "new"
              ? "Start new draft"
              : "Back up & reset"
        }
        onClose={() => {
          setConfirmation(null);
          setImported(null);
        }}
        onConfirm={confirmAction}
      />
    </div>
  );
}
