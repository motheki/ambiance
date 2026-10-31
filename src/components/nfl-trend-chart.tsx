"use client";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { number, type TrendPoint } from "@/components/nfl-ui";
const config = {
  value: { label: "Value", color: "var(--team-chart)" },
} satisfies ChartConfig;
export default function NflTrendChart({
  points,
  label,
}: {
  points: TrendPoint[];
  label: string;
}) {
  return (
    <ChartContainer
      config={{ value: { ...config.value, label } }}
      className="h-64 w-full"
      role="group"
      aria-label={`${label} line chart`}
    >
      <LineChart
        accessibilityLayer
        data={points}
        margin={{ left: 0, right: 16, top: 16, bottom: 8 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          minTickGap={24}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={56}
          tickFormatter={number}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Line
          dataKey="value"
          type="linear"
          stroke="var(--color-value)"
          strokeWidth={2.5}
          dot={{ r: 3 }}
          connectNulls={false}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  );
}
