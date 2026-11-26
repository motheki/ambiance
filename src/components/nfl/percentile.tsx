import type { SpiderAxis } from "@/lib/football/spider";
import { formatPercentile, ordinalSuffix } from "@/lib/format";

/**
 * Percentile ranks as a table: the readable view of the radar. Each row gives
 * the statistic, its value in its own unit, and where that value ranks among
 * peers. An unranked statistic keeps its value and shows a dash, never a
 * zero-length bar.
 *
 * The table is laid out as a grid so the bar takes whatever width the text
 * leaves, and a label wraps before the row overflows a narrow phone. The
 * explicit roles keep the table semantics that `display` drops.
 */
export function PercentileTable({ axes, label }: { axes: SpiderAxis[]; label: string }) {
  return (
    <table
      role="table"
      aria-label={label}
      className="grid grid-cols-[minmax(0,max-content)_max-content_minmax(2rem,1fr)_minmax(2rem,max-content)] gap-x-2.5 text-sm"
    >
      <thead role="rowgroup" className="contents">
        <tr
          role="row"
          className="col-span-full mb-1 grid grid-cols-subgrid items-end border-b border-border pb-1.5 text-xs text-muted-foreground"
        >
          <th role="columnheader" scope="col" className="text-left font-normal">
            Statistic
          </th>
          <th role="columnheader" scope="col" className="text-right font-normal">
            Value
          </th>
          <th role="columnheader" scope="col" className="col-span-2 text-right font-normal">
            Percentile
          </th>
        </tr>
      </thead>
      <tbody role="rowgroup" className="contents">
        {axes.map((axis) => {
          const ranked = axis.percentile !== null && Number.isFinite(axis.percentile);
          const value = ranked ? Math.max(0, Math.min(100, Math.round(axis.percentile!))) : null;
          return (
            <tr
              key={axis.key}
              role="row"
              className="col-span-full grid min-h-8 grid-cols-subgrid items-center py-1"
              title={axis.note ? `${axis.label}: ${axis.note}` : axis.label}
            >
              <th
                role="rowheader"
                scope="row"
                className="text-left leading-tight font-normal wrap-anywhere text-muted-foreground"
              >
                {axis.label}
              </th>
              <td role="cell" className="text-right font-medium whitespace-nowrap tabular-nums">
                {axis.display}
                {axis.unit && (
                  <span className="ml-1 text-xs font-normal text-muted-foreground">
                    {axis.unit}
                  </span>
                )}
              </td>
              <td role="cell" className="col-span-2 grid grid-cols-subgrid items-center">
                <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
                  {value !== null && (
                    <span
                      className="block h-full rounded-full bg-(--team-chart,var(--chart-1))"
                      style={{ width: `${Math.max(value, 2)}%` }}
                    />
                  )}
                </span>
                <span className="text-right font-semibold whitespace-nowrap tabular-nums">
                  {value === null ? (
                    <span className="font-normal text-muted-foreground">
                      {formatPercentile(null)}
                    </span>
                  ) : (
                    <>
                      {formatPercentile(value)}
                      <span className="text-xs font-normal text-muted-foreground">
                        {ordinalSuffix(value)}
                      </span>
                    </>
                  )}
                </span>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
