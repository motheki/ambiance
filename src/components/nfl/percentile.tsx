import type { SpiderAxis } from "@/lib/football/spider";
import { formatPercentile } from "@/lib/format";

function ordinal(value: number) {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][value % 10] ?? "th");
  return `${value}${suffix}`;
}

/**
 * Percentile ranks as a short list of meters: the table view of the radar.
 * An unranked statistic shows its value and a dash, never a zero-length bar.
 */
export function PercentileMeters({ axes, label }: { axes: SpiderAxis[]; label: string }) {
  return (
    <ul aria-label={label} className="flex flex-col">
      {axes.map((axis) => {
        const ranked = axis.percentile !== null && Number.isFinite(axis.percentile);
        const value = ranked ? Math.max(0, Math.min(100, Math.round(axis.percentile!))) : null;
        return (
          <li
            key={axis.key}
            className="grid min-h-8 grid-cols-[minmax(0,9.5rem)_3.75rem_minmax(2.5rem,1fr)_2rem] items-center gap-x-3 text-sm"
            title={axis.note ? `${axis.label}: ${axis.note}` : axis.label}
          >
            <span className="truncate text-muted-foreground">{axis.label}</span>
            <span className="text-right font-medium tabular-nums">{axis.display}</span>
            <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
              {value !== null && (
                <span
                  className="block h-full rounded-full bg-(--team-chart,var(--chart-1))"
                  style={{ width: `${Math.max(value, 2)}%` }}
                />
              )}
            </span>
            <span className="text-right font-semibold tabular-nums">
              {value === null ? (
                <span className="text-muted-foreground">{formatPercentile(null)}</span>
              ) : (
                <>
                  <span aria-hidden="true">{formatPercentile(value)}</span>
                  <span className="sr-only">{ordinal(value)} percentile</span>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
