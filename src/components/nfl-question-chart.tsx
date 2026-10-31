"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { number } from "@/components/nfl-ui";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";

export default function QuestionChart({
  rows,
  label,
}: {
  rows: { name: string; value: number }[];
  label: string;
}) {
  return (
    <ChartContainer
      config={{ value: { label, color: "var(--chart-1)" } }}
      className="h-80 w-full"
      role="group"
      aria-label={`${label} by player bar chart`}
    >
      <BarChart
        accessibilityLayer
        data={rows}
        layout="vertical"
        margin={{ left: 0, right: 24, top: 4, bottom: 4 }}
      >
        <CartesianGrid horizontal={false} />
        <XAxis
          type="number"
          tickLine={false}
          axisLine={false}
          tickFormatter={number}
        />
        <YAxis
          dataKey="name"
          type="category"
          width={120}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11 }}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar
          dataKey="value"
          fill="var(--color-value)"
          radius={4}
          isAnimationActive={false}
        />
      </BarChart>
    </ChartContainer>
  );
}
