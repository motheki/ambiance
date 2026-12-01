"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { cn } from "@/lib/utils";

export type SectionLink = { id: string; label: string };

/** How far below the bar a section's top may sit and still count as current. */
const READ_LINE = 32;
/** Quiet time after the last scroll event before a jump counts as finished. */
const SETTLE_MS = 150;

/**
 * Sticky single-row jump bar for long pages. It scrolls horizontally on
 * phones instead of wrapping. Jumps replace the URL hash rather than pushing
 * history entries, so Back leaves the page instead of replaying every jump.
 *
 * The current section is the last one whose top has passed just under the
 * bar, or the last section once the page can't scroll further. A jump holds
 * its section until its scroll settles, so the smooth scroll past earlier
 * sections, or a short last section that can't reach the bar, doesn't move
 * the highlight off the section the reader picked.
 */
export function SectionBar({
  sections,
  label = "Page sections",
}: {
  sections: SectionLink[];
  label?: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const jumping = useRef<string | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (jumping.current || !nav.current) return;
      const targets = sections
        .map(({ id }) => document.getElementById(id))
        .filter(
          (element): element is HTMLElement => element !== null && element.offsetParent !== null,
        );
      if (!targets.length) return;
      const root = document.documentElement;
      if (root.scrollTop > 0 && window.innerHeight + root.scrollTop >= root.scrollHeight - 2) {
        setActive(targets[targets.length - 1].id);
        return;
      }
      const line = nav.current.getBoundingClientRect().bottom + READ_LINE;
      let current = targets[0];
      for (const target of targets)
        if (target.getBoundingClientRect().top <= line) current = target;
        else break;
      setActive(current.id);
    };
    const onScroll = () => {
      if (jumping.current) {
        // Release the jump once its scroll stops.
        clearTimeout(settle.current);
        settle.current = setTimeout(() => (jumping.current = null), SETTLE_MS);
        return;
      }
      if (!frame) frame = requestAnimationFrame(measure);
    };
    // The reader taking over mid-jump hands the highlight back to the scroll.
    const takeOver = () => {
      if (!jumping.current) return;
      jumping.current = null;
      clearTimeout(settle.current);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("wheel", takeOver, { passive: true });
    window.addEventListener("touchstart", takeOver, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(settle.current);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("wheel", takeOver);
      window.removeEventListener("touchstart", takeOver);
    };
  }, [sections]);

  useEffect(() => {
    if (!active) return;
    const row = list.current;
    const link = row?.querySelector<HTMLElement>(`[data-section="${CSS.escape(active)}"]`);
    if (!row || !link) return;
    // Scroll only the bar; scrollIntoView could interrupt a smooth page scroll.
    const start = link.offsetLeft - row.offsetLeft;
    if (start < row.scrollLeft || start + link.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollTo({ left: Math.max(0, start - 16) });
  }, [active]);

  function jump(event: MouseEvent<HTMLAnchorElement>, id: string) {
    const target = document.getElementById(id);
    if (!target || event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    jumping.current = id;
    // Released by the first quiet gap in the scroll, or now if nothing moves.
    clearTimeout(settle.current);
    settle.current = setTimeout(() => (jumping.current = null), SETTLE_MS);
    setActive(id);
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({
      behavior: smooth ? "smooth" : "auto",
      block: "start",
    });
    // Focus follows the jump for keyboard and screen reader users; the target
    // is not a control, so it draws no focus ring (see .section-target).
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.classList.add("section-target");
    target.focus({ preventScroll: true });
    history.replaceState(history.state, "", `#${id}`);
  }

  return (
    <nav ref={nav} aria-label={label} className="section-bar surface-glass">
      <ul ref={list} className="no-scrollbar flex gap-1 overflow-x-auto px-1">
        {sections.map(({ id, label: text }) => (
          <li key={id} className="shrink-0">
            <a
              href={`#${id}`}
              data-section={id}
              aria-current={active === id ? "location" : undefined}
              onClick={(event) => jump(event, id)}
              className={cn(
                "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
                "aria-[current=location]:bg-secondary aria-[current=location]:text-foreground",
              )}
            >
              {text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
