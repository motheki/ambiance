"use client";

import { useEffect, useRef } from "react";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import type { SegmentOption } from "@/components/data/segmented";
import { cn } from "@/lib/utils";

/**
 * A one-of-many filter drawn like the page's section bar: a bordered row of
 * pills that scrolls sideways on phones instead of wrapping. Radio semantics
 * with one tab stop. The checked pill is kept in view inside the row.
 */
export function FilterBar<T extends string>({
  label,
  value,
  onValueChange,
  options,
  className,
}: {
  label: string;
  value: T;
  onValueChange: (value: T) => void;
  options: SegmentOption<T>[];
  className?: string;
}) {
  const row = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const scroller = row.current?.querySelector<HTMLElement>("[role=radiogroup]");
    const item = scroller?.querySelector<HTMLElement>("[data-checked]");
    if (!scroller || !item) return;
    // Scroll only the row; scrollIntoView would also move the page.
    const start = item.offsetLeft - scroller.offsetLeft;
    if (
      start < scroller.scrollLeft ||
      start + item.offsetWidth > scroller.scrollLeft + scroller.clientWidth
    )
      scroller.scrollTo({ left: Math.max(0, start - 16) });
  }, [value]);

  return (
    <div ref={row} className={cn("filter-bar", className)}>
      <SegmentedControl
        aria-label={label}
        value={value}
        onValueChange={(next) => {
          if (next) onValueChange(next as T);
        }}
        className="no-scrollbar relative flex w-full min-w-0 gap-1 overflow-x-auto px-1"
      >
        {options.map((option) => (
          <SegmentedControlItem
            key={option.value}
            value={option.value}
            disabled={option.disabled}
            title={option.title}
            className="inline-flex h-9 shrink-0 items-center rounded-md px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-checked:bg-secondary data-checked:text-foreground data-disabled:opacity-50"
          >
            {option.label}
          </SegmentedControlItem>
        ))}
      </SegmentedControl>
    </div>
  );
}
