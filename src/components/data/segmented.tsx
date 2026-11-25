"use client";

import type { ReactNode } from "react";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { cn } from "@/lib/utils";

export type SegmentOption<T extends string> = {
  value: T;
  label: ReactNode;
  /** Expansion shown on hover, e.g. "Quarterbacks" for "QB". */
  title?: string;
  disabled?: boolean;
};

/**
 * A compact one-of-few switch (Season | Career, Table | Chart). Radio
 * semantics with one tab stop; the indicator slides behind the checked item.
 */
export function Segmented<T extends string>({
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
  return (
    <SegmentedControl
      aria-label={label}
      value={value}
      onValueChange={(next) => {
        if (next) onValueChange(next as T);
      }}
      className={cn(
        "relative isolate inline-flex max-w-full shrink-0 items-center rounded-lg bg-secondary p-0.5",
        className,
      )}
    >
      <SegmentedControlIndicator className="absolute top-(--segmented-control-indicator-top) left-(--segmented-control-indicator-left) -z-10 h-(--segmented-control-indicator-height) w-(--segmented-control-indicator-width) rounded-md bg-card shadow-elevation-1 motion-safe:transition-[left,width] motion-safe:duration-150" />
      {options.map((option) => (
        <SegmentedControlItem
          key={option.value}
          value={option.value}
          disabled={option.disabled}
          title={option.title}
          className="inline-flex h-8 min-w-8 items-center justify-center gap-1.5 rounded-md px-2.5 text-[0.8125rem] font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-checked:text-foreground data-disabled:opacity-50 [&_svg]:size-4"
        >
          {option.label}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}
