"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { cn } from "@/lib/utils";

export type SectionLink = { id: string; label: string };

/**
 * Sticky single-row jump bar for long pages. It scrolls horizontally on
 * phones instead of wrapping. Jumps replace the URL hash rather than pushing
 * history entries, so Back leaves the page instead of replaying every jump.
 */
export function SectionBar({
  sections,
  label = "Page sections",
}: {
  sections: SectionLink[];
  label?: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const targets = sections
      .map(({ id }) => document.getElementById(id))
      .filter((element): element is HTMLElement => element !== null);
    if (!targets.length || !("IntersectionObserver" in window)) return;
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
          else visible.delete(entry.target.id);
        const first = sections.find(({ id }) => visible.has(id));
        if (first) setActive(first.id);
      },
      { rootMargin: "-30% 0px -55% 0px" },
    );
    for (const target of targets) observer.observe(target);
    return () => observer.disconnect();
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
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
    target.focus({ preventScroll: true });
    history.replaceState(history.state, "", `#${id}`);
    setActive(id);
  }

  return (
    <nav aria-label={label} className="section-bar surface-glass">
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
