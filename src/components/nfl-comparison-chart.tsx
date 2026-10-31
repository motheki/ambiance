"use client";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis, Cell } from "recharts";
import { number } from "@/components/nfl-ui";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
export default function ComparisonChart({
  rows,
  label,
}: {
  rows: { label: string; value: number | null; color: string }[];
  label: string;
}) {
  return (
    <ChartContainer
      config={{ value: { label, color: "var(--team-chart)" } }}
      className="h-56 w-full"
      role="group"
      aria-label={`${label} team comparison`}
    >
      <BarChart accessibilityLayer data={rows} margin={{ top: 12, right: 12 }}>
        <CartesianGrid vertical={false} />
        <XAxis dataKey="label" tickLine={false} axisLine={false} />
        <YAxis
          width={56}
          tickLine={false}
          axisLine={false}
          tickFormatter={number}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="value" radius={4} isAnimationActive={false}>
          {rows.map((r, i) => (
            <Cell key={i} fill={r.color} />
          ))}
        </Bar>
      </BarChart>
    </ChartContainer>
  );
}
