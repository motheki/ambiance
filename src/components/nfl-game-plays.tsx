"use client";

import { useEffect, useRef, useState } from "react";
import type { GameProfile } from "@/lib/nfl-types";
import { loadGamePlays, mergeGamePlays } from "./game-play-loader";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NoData } from "@/components/nfl-shared";

type Props = Pick<
  GameProfile,
  "plays" | "playCount" | "playDetailAvailable" | "nextPlayCursor"
> & {
  id: string;
  completed?: boolean;
};
export function NflGamePlays({ id, completed, ...initial }: Props) {
  const [state, setState] = useState({
    plays: initial.plays,
    cursor: initial.nextPlayCursor ?? null,
    available: initial.playDetailAvailable ?? true,
    count: initial.playCount,
    notice: "",
  });
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function loadMore() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    try {
      const { page, restarted } = await loadGamePlays(
        id,
        state.cursor,
        AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]),
      );
      if (!controller.signal.aborted)
        setState((previous) => ({
          plays: mergeGamePlays(previous.plays, page, restarted),
          cursor: page.nextCursor,
          available: page.available,
          count: restarted ? undefined : previous.count,
          notice: restarted
            ? "Game data changed. Showing the latest first page; load more to continue."
            : "",
        }));
    } catch (failure) {
      if (!controller.signal.aborted)
        setError(
          failure instanceof Error
            ? failure.message
            : "More plays could not be loaded. Please try again.",
        );
    } finally {
      if (!controller.signal.aborted) setPending(false);
      request.current = null;
    }
  }
  const scoring = state.plays.filter((play) => play.scoringPlay);
  const partial =
    state.available &&
    (state.cursor !== null ||
      (state.count !== undefined && state.count > state.plays.length));
  const periods = new Map<number | null, GameProfile["plays"]>();
  for (const play of state.plays) {
    const rows = periods.get(play.period) ?? [];
    rows.push(play);
    periods.set(play.period, rows);
  }
  const unavailable =
    completed === false
      ? "Play-by-play is not published yet for this game."
      : state.available
        ? "No play-by-play records are available for this game."
        : "Detailed plays are unavailable in this snapshot. Detail may not have been retained or included; missing detail does not mean no plays occurred.";
  return (
    <>
      <Card id="scoring-plays">
        <CardHeader>
          <CardTitle>
            <h2>Scoring plays{partial ? " in loaded plays" : ""}</h2>
          </CardTitle>
          <CardDescription>
            {partial
              ? "Only scoring events among the loaded plays are shown, not the full game scoring summary."
              : "Recorded scoring events"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {scoring.length ? (
            <ol className="flex flex-col gap-6">
              {scoring.map((play) => (
                <li key={play.id} className="flex flex-col gap-2">
                  <p className="text-xs font-medium text-muted-foreground">
                    {play.period === null
                      ? "Period unavailable"
                      : `Period ${play.period}`}{" "}
                    · {play.clock ?? "Clock unavailable"}
                  </p>
                  <p className="text-sm leading-relaxed">{play.text}</p>
                </li>
              ))}
            </ol>
          ) : (
            <NoData
              title={
                !state.available
                  ? "Scoring detail unavailable"
                  : partial
                    ? "No scoring events in loaded plays"
                    : "No scoring plays available"
              }
              detail={
                !state.available
                  ? unavailable
                  : partial
                    ? "Load more plays to see later scoring events."
                    : "Scoring events are unavailable in the recorded plays."
              }
            />
          )}
          {state.cursor !== null && (
            <a
              href="#play-by-play"
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              View play-by-play and load more
            </a>
          )}
        </CardContent>
      </Card>
      <Card id="play-by-play" aria-busy={pending}>
        <CardHeader>
          <CardTitle>
            <h2>Play-by-play</h2>
          </CardTitle>
          {state.available && (
            <CardDescription>
              {state.plays.length} loaded
              {state.count !== undefined
                ? ` of ${state.count} observed plays`
                : " plays"}{" "}
              · In game order
            </CardDescription>
          )}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {state.plays.length ? (
            [...periods].map(([period, plays], index) => (
              <details
                key={period ?? "unknown"}
                open={index === 0}
                className="rounded-lg border px-4"
              >
                <summary className="min-h-11 cursor-pointer py-3 font-medium">
                  {period === null
                    ? "Other events"
                    : period > 4
                      ? `Overtime ${period - 4}`
                      : `Quarter ${period}`}
                  <span className="ml-2 text-sm text-muted-foreground">
                    {plays.length} loaded plays
                  </span>
                </summary>
                <ol className="flex flex-col divide-y">
                  {plays.map((play) => (
                    <li
                      key={play.id}
                      className="flex flex-col gap-2 py-4 sm:flex-row sm:gap-5"
                    >
                      <div className="flex shrink-0 items-start gap-2 sm:w-28 sm:flex-col">
                        <span className="text-sm font-medium tabular-nums">
                          {play.clock ?? "—"}
                        </span>
                        {play.scoringPlay && (
                          <Badge variant="secondary">Scoring play</Badge>
                        )}
                      </div>
                      <p className="min-w-0 text-sm leading-relaxed">
                        {play.text}
                      </p>
                    </li>
                  ))}
                </ol>
              </details>
            ))
          ) : (
            <NoData title="Play-by-play unavailable" detail={unavailable} />
          )}
          <p
            role="status"
            aria-live="polite"
            className="text-sm text-muted-foreground"
          >
            {pending
              ? "Loading more plays…"
              : state.notice ||
                (state.available ? `${state.plays.length} plays loaded.` : "")}
          </p>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          {state.available && (state.cursor !== null || error) && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11 w-fit"
              disabled={pending}
              onClick={loadMore}
            >
              {pending
                ? "Loading…"
                : error
                  ? "Retry loading plays"
                  : "Load more plays"}
            </Button>
          )}
        </CardContent>
      </Card>
    </>
  );
}
