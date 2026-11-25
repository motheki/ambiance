import type { ReactNode } from "react";
import { ChartViewport, type ChartSize } from "@/components/chart-viewport";
import { cn } from "@/lib/utils";

export type LegendItem = { label: string; color: string };

/**
 * Standard chart placement: title and controls above, the chart at one of the
 * standard heights, the legend below and left-aligned.
 */
export function ChartFrame({
  title,
  actions,
  legend,
  size = "md",
  className,
  children,
}: {
  title?: ReactNode;
  actions?: ReactNode;
  legend?: LegendItem[];
  size?: ChartSize;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div data-slot="chart-frame" className={cn("flex min-w-0 flex-col gap-3", className)}>
      {(title || actions) && (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {title && <p className="text-sm font-medium">{title}</p>}
          {actions}
        </div>
      )}
      <ChartViewport size={size}>{children}</ChartViewport>
      {legend && legend.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {legend.map((item) => (
            <li key={item.label} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-xs"
                style={{ background: item.color }}
              />
              {item.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
