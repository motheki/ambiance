"use client";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart } from "recharts";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";

export type SpiderPoint = {
  axis: string;
  label: string;
  display: string;
  percentile: number;
};

function ordinal(value: number) {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][value % 10] ?? "th");
  return `${value}${suffix}`;
}
function SpiderTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly { payload?: SpiderPoint }[];
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="grid gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <span className="font-medium">{point.label}</span>
      <span className="text-muted-foreground tabular-nums">
        {point.display} · {ordinal(point.percentile)} percentile
      </span>
    </div>
  );
}
export default function StatSpiderChart({
  points,
  label,
}: {
  points: SpiderPoint[];
  label: string;
}) {
  return (
    <ChartContainer
      config={{
        percentile: {
          label: "Percentile",
          color: "var(--team-chart, var(--chart-1))",
        },
      }}
      className="mx-auto aspect-square h-full max-w-full"
      role="group"
      aria-label={`${label} radar chart`}
    >
      <RadarChart accessibilityLayer data={points} outerRadius="72%">
        <PolarGrid gridType="polygon" />
        <PolarAngleAxis dataKey="axis" tick={{ fontSize: 11 }} />
        <PolarRadiusAxis domain={[0, 100]} tickCount={5} tick={false} axisLine={false} />
        <ChartTooltip content={<SpiderTooltip />} />
        <Radar
          dataKey="percentile"
          stroke="var(--color-percentile)"
          strokeWidth={2}
          fill="var(--color-percentile)"
          fillOpacity={0.22}
          dot={{ r: 4, fillOpacity: 1 }}
          isAnimationActive={false}
        />
      </RadarChart>
    </ChartContainer>
  );
}
