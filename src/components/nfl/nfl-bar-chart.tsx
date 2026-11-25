"use client";

import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { formatStat, type StatKind } from "@/lib/format";

export type BarPoint = { label: string; value: number | null };

/** One series over discrete periods (games, seasons). Missing periods stay empty, never zero. */
export default function NflBarChart({
  points,
  label,
  kind,
}: {
  points: BarPoint[];
  label: string;
  kind: StatKind;
}) {
  const format = (value: number) => formatStat(value, kind);
  const negative = points.some((point) => (point.value ?? 0) < 0);
  return (
    <ChartContainer
      config={{ value: { label, color: "var(--team-chart, var(--chart-1))" } }}
      className="aspect-auto size-full"
      role="group"
      aria-label={`${label} bar chart`}
    >
      <BarChart
        accessibilityLayer
        data={points}
        margin={{ left: 0, right: 8, top: 12, bottom: 0 }}
        barCategoryGap="22%"
      >
        <CartesianGrid vertical={false} strokeOpacity={0.5} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} minTickGap={8} fontSize={11} />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={48}
          fontSize={11}
          tickFormatter={format}
          allowDecimals={kind !== "count"}
        />
        {negative && <ReferenceLine y={0} stroke="var(--border)" />}
        <ChartTooltip
          cursor={{ fill: "var(--muted)", opacity: 0.5 }}
          content={
            <ChartTooltipContent
              hideIndicator
              formatter={(value) => (
                <span className="flex w-full justify-between gap-4">
                  <span className="text-muted-foreground">{label}</span>
                  <span className="font-medium tabular-nums">
                    {formatStat(typeof value === "number" ? value : null, kind)}
                  </span>
                </span>
              )}
            />
          }
        />
        <Bar
          dataKey="value"
          fill="var(--color-value)"
          radius={[4, 4, 0, 0]}
          maxBarSize={40}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}
