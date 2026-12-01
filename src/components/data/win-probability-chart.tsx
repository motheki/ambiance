"use client";

import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { AWAY_COLOR, HOME_COLOR, periodName } from "@/components/data/win-probability-format";

export type WinPoint = {
  period: number | null;
  clock: string | null;
  home: number;
  homeScore: number | null;
  awayScore: number | null;
  text: string | null;
};

/**
 * The home team's win probability after every play, on a 0–100 scale. The area
 * between the line and 50% takes the color of the team that is ahead; the axis
 * names the side each half belongs to.
 */
export default function WinProbabilityChart({
  points,
  home,
  away,
}: {
  points: WinPoint[];
  home: string;
  away: string;
}) {
  const gradient = `win-split-${useId().replace(/:/g, "")}`;
  const data = points.map((point, index) => ({
    ...point,
    index,
    value: point.home * 100,
  }));
  const max = Math.max(...data.map((d) => d.value));
  const min = Math.min(...data.map((d) => d.value));
  // Where 50% falls inside the plotted range, for the two-color fill.
  const split = max <= 50 ? 0 : min >= 50 ? 1 : (max - 50) / (max - min);
  const periodStarts = data.filter(
    (point, index) =>
      index > 0 &&
      point.period !== null &&
      point.period !== data[index - 1].period &&
      point.period > 1,
  );
  const tick = (value: number) =>
    value === 50 ? "50%" : value > 50 ? `${home} ${value}%` : `${away} ${100 - value}%`;
  return (
    <ChartContainer
      config={{
        value: { label: `${home} win probability`, color: HOME_COLOR },
      }}
      className="aspect-auto size-full"
      role="group"
      aria-label={`Win probability chart, ${home} against ${away}`}
    >
      <AreaChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset={split} stopColor={HOME_COLOR} stopOpacity={0.7} />
            <stop offset={split} stopColor={AWAY_COLOR} stopOpacity={0.7} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} strokeOpacity={0.5} />
        <XAxis dataKey="index" type="number" domain={[0, data.length - 1]} hide />
        <YAxis
          domain={[0, 100]}
          ticks={[0, 25, 50, 75, 100]}
          tickFormatter={tick}
          tickLine={false}
          axisLine={false}
          width={84}
          fontSize={11}
        />
        <ReferenceLine y={50} stroke="var(--border)" />
        {periodStarts.map((point) => (
          <ReferenceLine
            key={point.index}
            x={point.index}
            stroke="var(--border)"
            strokeDasharray="3 3"
            label={{
              value: periodName(point.period),
              position: "insideTopLeft",
              fontSize: 10,
              fill: "var(--muted-foreground)",
            }}
          />
        ))}
        <ChartTooltip
          cursor={{ stroke: "var(--muted-foreground)", strokeOpacity: 0.5 }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as (typeof data)[number]) : undefined;
            if (!point) return null;
            const leader = point.value >= 50 ? home : away;
            const chance = point.value >= 50 ? point.value : 100 - point.value;
            return (
              <div className="grid max-w-64 gap-1 rounded-lg border bg-background px-2.5 py-1.5 text-xs shadow-xl">
                <p className="font-medium">
                  {periodName(point.period)}
                  {point.clock && ` · ${point.clock}`}
                  {point.homeScore !== null && point.awayScore !== null && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {away} {point.awayScore}, {home} {point.homeScore}
                    </span>
                  )}
                </p>
                <p className="tabular-nums">
                  {leader} {chance.toFixed(1)}%
                </p>
                {point.text && <p className="text-muted-foreground">{point.text}</p>}
              </div>
            );
          }}
        />
        <Area
          type="stepAfter"
          dataKey="value"
          baseValue={50}
          stroke="var(--foreground)"
          strokeOpacity={0.7}
          strokeWidth={1.25}
          fill={`url(#${gradient})`}
          // The gradient sets the opacity. Recharts' own 60% on top turns a dark club color gray.
          fillOpacity={1}
          isAnimationActive={false}
          dot={false}
          activeDot={{ r: 3 }}
        />
      </AreaChart>
    </ChartContainer>
  );
}
