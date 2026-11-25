import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type StatItem = {
  key?: string;
  label: ReactNode;
  value: ReactNode;
  /** Expansion of an abbreviated label, shown as a native tooltip. */
  title?: string;
  /** A secondary line under the value, e.g. a rank or a sample size. */
  detail?: ReactNode;
};

/**
 * Compact label/value pairs. Values share one size and tabular figures so
 * columns of numbers line up; labels are small and muted.
 */
export function StatGrid({
  items,
  columns = "auto",
  className,
}: {
  items: StatItem[];
  /** "auto" fills the width with ~9rem cells; a number fixes the column count from `sm`. */
  columns?: "auto" | 2 | 3 | 4 | 6;
  className?: string;
}) {
  return (
    <dl
      data-slot="stat-grid"
      className={cn(
        "grid gap-x-4 gap-y-3",
        columns === "auto" && "grid-cols-[repeat(auto-fill,minmax(min(9rem,100%),1fr))]",
        columns === 2 && "grid-cols-2",
        columns === 3 && "grid-cols-2 sm:grid-cols-3",
        columns === 4 && "grid-cols-2 sm:grid-cols-4",
        columns === 6 && "grid-cols-2 sm:grid-cols-3 lg:grid-cols-6",
        className,
      )}
    >
      {items.map((item, index) => (
        <div
          key={item.key ?? index}
          className="grid min-w-0 grid-rows-[1fr_auto] gap-0.5 border-l-2 border-border pl-3"
        >
          <dt className="text-xs leading-snug text-pretty text-muted-foreground" title={item.title}>
            {item.label}
          </dt>
          <dd className="text-lg leading-tight font-semibold tabular-nums">{item.value}</dd>
          {item.detail && (
            <dd className="row-start-3 text-xs text-muted-foreground">{item.detail}</dd>
          )}
        </div>
      ))}
    </dl>
  );
}
