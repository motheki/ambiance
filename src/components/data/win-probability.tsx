"use client";

import dynamic from "next/dynamic";
import { ChartFrame } from "@/components/data/chart-frame";
import { Skeleton } from "@/components/ui/skeleton";
import type { WinPoint } from "@/components/data/win-probability-chart";
import { AWAY_COLOR, HOME_COLOR } from "@/components/data/win-probability-format";

const Chart = dynamic(() => import("@/components/data/win-probability-chart"), {
  ssr: false,
  loading: () => <Skeleton className="size-full" aria-label="Loading chart" />,
});

export function WinProbability({
  points,
  home,
  away,
}: {
  points: WinPoint[];
  home: string;
  away: string;
}) {
  return (
    <ChartFrame
      size="lg"
      legend={[
        { label: `${away} ahead`, color: AWAY_COLOR },
        { label: `${home} ahead`, color: HOME_COLOR },
      ]}
    >
      <Chart points={points} home={home} away={away} />
    </ChartFrame>
  );
}
