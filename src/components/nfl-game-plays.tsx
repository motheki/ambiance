"use client";

import { useEffect, useRef, useState } from "react";
import type { GameProfile } from "@/lib/nfl-types";
import { loadGamePlays, mergeGamePlays } from "./game-play-loader";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/data/segmented";
import { Panel } from "@/components/nfl/panel";
import { cn } from "@/lib/utils";

type Props = Pick<GameProfile, "plays" | "playCount" | "playDetailAvailable" | "nextPlayCursor"> & {
  id: string;
  completed?: boolean;
};
type Play = GameProfile["plays"][number];

function periodLabel(period: number | null, short = false) {
  if (period === null) return short ? "Other" : "Other events";
  if (period > 4) return short ? `OT${period > 5 ? period - 4 : ""}` : `Overtime ${period - 4}`;
  return short ? `Q${period}` : `Quarter ${period}`;
}

/**
 * Play-by-play as one dense list: clock and description, scoring plays marked,
 * filtered by quarter or to scoring plays only. Pages load on request.
 */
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
  const [view, setView] = useState("all");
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
          notice: restarted ? "Game data changed; showing the latest plays." : "",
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
  const partial =
    state.available &&
    (state.cursor !== null || (state.count !== undefined && state.count > state.plays.length));
  const periods = [...new Set(state.plays.map((play) => play.period))];
  const scoring = state.plays.filter((play) => play.scoringPlay);
  const shown = state.plays.filter((play) =>
    view === "all" ? true : view === "scoring" ? play.scoringPlay : String(play.period) === view,
  );
  const groups = new Map<number | null, Play[]>();
  for (const play of shown) groups.set(play.period, [...(groups.get(play.period) ?? []), play]);
  const unavailable =
    completed === false
      ? "Play-by-play is not published yet for this game."
      : state.available
        ? "No plays recorded for this game."
        : "Detailed plays are unavailable in this snapshot. They may not have been retained or included; missing detail does not mean no plays occurred.";
  return (
    <Panel
      id="play-by-play"
      title="Plays"
      meta={
        state.available && state.plays.length
          ? `${state.plays.length}${state.count !== undefined ? ` of ${state.count}` : ""} loaded`
          : undefined
      }
      info={
        partial
          ? "Plays load in pages, in game order. Scoring shows scoring plays among the loaded plays only."
          : "Every recorded play, in game order."
      }
      infoLabel="About plays"
      actions={
        state.plays.length > 0 && (
          <div className="no-scrollbar max-w-full overflow-x-auto">
            <Segmented
              label="Show plays"
              value={view}
              onValueChange={setView}
              options={[
                { value: "all", label: "All" },
                ...(scoring.length
                  ? [
                      {
                        value: "scoring",
                        label: "Scoring",
                        title: partial
                          ? `${scoring.length} scoring plays in loaded plays`
                          : `${scoring.length} scoring plays`,
                      },
                    ]
                  : []),
                ...periods.map((period) => ({
                  value: String(period),
                  label: periodLabel(period, true),
                  title: periodLabel(period),
                })),
              ]}
            />
          </div>
        )
      }
    >
      {view === "scoring" && partial && (
        <p className="text-xs text-muted-foreground">
          Scoring plays in loaded plays, not the full game scoring summary.
        </p>
      )}
      <div aria-busy={pending} className="flex flex-col">
        {shown.length ? (
          [...groups].map(([period, plays]) => (
            <section
              key={period ?? "other"}
              aria-label={periodLabel(period)}
              className="flex flex-col"
            >
              <h3 className="sticky top-[calc(var(--header-height)+var(--section-bar-gap)+var(--section-bar-height))] z-[1] border-b border-border bg-card py-1.5 text-xs font-semibold text-muted-foreground">
                {periodLabel(period)}
              </h3>
              <ol className="flex flex-col">
                {plays.map((play) => (
                  <li
                    key={play.id}
                    className={cn(
                      "grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 border-b border-border/70 py-1.5 text-sm last:border-0",
                      play.scoringPlay &&
                        "-mx-2 rounded-md border-0 bg-secondary/70 px-2 font-medium",
                    )}
                  >
                    <span className="pt-px text-xs text-muted-foreground tabular-nums">
                      {play.clock ?? "—"}
                    </span>
                    <p className="max-w-[80ch] leading-snug text-pretty">
                      {play.scoringPlay && (
                        <span className="mr-1.5 inline-flex rounded-[4px] bg-primary px-1 text-[0.625rem] leading-4 font-semibold tracking-wide text-primary-foreground uppercase">
                          Score
                        </span>
                      )}
                      {play.text}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          ))
        ) : (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {state.plays.length ? "No plays in this view" : unavailable}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {state.available && (state.cursor !== null || error) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            disabled={pending}
            onClick={loadMore}
          >
            {pending ? "Loading…" : error ? "Retry" : "Load more plays"}
          </Button>
        )}
        <p role="status" aria-live="polite" className="text-xs text-muted-foreground">
          {pending ? "Loading more plays…" : state.notice}
        </p>
        {error && (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        )}
      </div>
    </Panel>
  );
}
