import type { FootballMetric } from "@/lib/nfl-types";
import { formatMetric, formatYear } from "@/lib/format";
import { metricLabel } from "@/lib/football/position-metrics";
import { cn } from "@/lib/utils";

export function metricText(metric: FootballMetric) {
  return /year$/i.test(metric.key) && metric.value !== null
    ? formatYear(metric.value)
    : formatMetric(metric);
}

/** Label-value rows in columns, for named measurements that do not form a table. */
export function MetricList({
  metrics,
  label,
  className,
}: {
  metrics: FootballMetric[];
  label: string;
  className?: string;
}) {
  return (
    <dl
      aria-label={label}
      className={cn(
        "grid grid-cols-[repeat(auto-fill,minmax(min(16rem,100%),1fr))] gap-x-6",
        className,
      )}
    >
      {metrics.map((metric, index) => (
        <div
          key={`${metric.category}-${metric.key}-${index}`}
          className="flex min-h-9 items-center justify-between gap-3 border-b border-border text-sm"
        >
          <dt className="min-w-0 text-muted-foreground">{metricLabel(metric)}</dt>
          <dd className="font-medium tabular-nums">{metricText(metric)}</dd>
        </div>
      ))}
    </dl>
  );
}
