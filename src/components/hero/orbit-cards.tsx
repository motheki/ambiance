"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { IntentLink as Link } from "@/components/intent-link";
import { EntityImage } from "@/components/data/entity-image";
import { useHeroStage } from "@/components/hero/hero-stage";
import type { OrbitDecks, OrbitItem } from "@/components/hero/deck";
import { ORBIT_SEATS, type Chapter } from "@/components/hero/orbit";

const LEAGUE_TAG = { nfl: "NFL", college: "College" } as const;
/** How long the cards take to fade before a chapter's set replaces them (see `.hero-orbit`). */
const LEAVE_MS = 170;

type View = {
  chapter: Chapter;
  /** The deck entry each seat shows, and the next entry to deal. */
  shown: number[];
  next: number;
  leaving: boolean;
};
const dealt = (chapter: Chapter): View => ({
  chapter,
  shown: ORBIT_SEATS.map((_, index) => index),
  next: ORBIT_SEATS.length,
  leaving: false,
});

/**
 * The cards on the ring. The stage's clock places them; this decides what each
 * shows. A card rounding the back of the ring comes out as the next of its deck,
 * and scrolling to a league swaps the whole deck for that league's.
 *
 * The ring is decoration for assistive technology: the panels below list the
 * same leaders and link to the same pages, and they hold still.
 */
export function OrbitCards({ decks }: { decks: OrbitDecks }) {
  const stage = useHeroStage();
  const seats = useRef<(HTMLLIElement | null)[]>([]);
  const [view, setView] = useState(() => dealt("all"));
  const deck = decks[view.chapter];

  const pass = useEffectEvent((seat: number) => {
    setView((current) => {
      const size = decks[current.chapter].length;
      // With no more entries than seats, every entry is already on the ring.
      if (current.leaving || size <= ORBIT_SEATS.length) return current;
      const shown = [...current.shown];
      shown[seat] = current.next % size;
      return { ...current, shown, next: current.next + 1 };
    });
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const turnTo = useEffectEvent((chapter: Chapter, immediate: boolean) => {
    clearTimeout(timer.current);
    if (immediate) return setView(dealt(chapter));
    setView((current) => ({ ...current, leaving: true }));
    timer.current = setTimeout(() => setView(dealt(chapter)), LEAVE_MS);
  });
  useEffect(() => {
    stage?.attach({ seats: () => seats.current, pass, chapter: turnTo });
    return () => {
      clearTimeout(timer.current);
      stage?.attach(null);
    };
  }, [stage]);

  return (
    <ul className="hero-orbit" aria-hidden="true" data-leaving={view.leaving || undefined}>
      {ORBIT_SEATS.map((_, index) => {
        const item = deck[view.shown[index]];
        return (
          <li
            key={index}
            ref={(element) => {
              seats.current[index] = element;
            }}
            data-hero-seat
            className="hero-seat"
            style={{ "--seat": index } as React.CSSProperties}
          >
            {item && <OrbitCard key={item.key} item={item} />}
          </li>
        );
      })}
    </ul>
  );
}

function OrbitCard({ item }: { item: OrbitItem }) {
  return (
    <Link
      href={item.href}
      tabIndex={-1}
      transitionTypes={["nav-forward"]}
      data-kind={item.kind}
      className="hero-card dotted-card"
    >
      {item.kind === "player" ? (
        <>
          <span className="flex items-center gap-2.5">
            <EntityImage decorative src={item.image} name={item.name} kind={item.imageKind} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-semibold">{item.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {[item.detail, LEAGUE_TAG[item.league]].filter(Boolean).join(" · ")}
              </span>
            </span>
          </span>
          <span className="flex items-baseline justify-between gap-3 border-t dotted-edge pt-1.5">
            <span className="truncate text-xs text-muted-foreground">{item.stat}</span>
            <span className="text-base leading-none font-semibold tabular-nums">{item.value}</span>
          </span>
        </>
      ) : (
        <>
          <span className="flex items-baseline justify-between gap-3">
            <span className="truncate text-xs font-semibold">{item.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {LEAGUE_TAG[item.league]}
            </span>
          </span>
          <span className="flex flex-col gap-1">
            {item.bars.map((bar, index) => (
              <span key={index} className="hero-bar">
                <span className="truncate text-muted-foreground">{bar.name}</span>
                <span className="hero-bar-track">
                  <span
                    className="hero-bar-fill"
                    style={{ width: `${Math.round(bar.share * 100)}%` }}
                  />
                </span>
                <span className="text-right font-medium tabular-nums">{bar.value}</span>
              </span>
            ))}
          </span>
        </>
      )}
    </Link>
  );
}
