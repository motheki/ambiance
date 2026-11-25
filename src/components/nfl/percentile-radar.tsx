"use client";

import dynamic from "next/dynamic";
import { ChartViewport } from "@/components/chart-viewport";
import { Skeleton } from "@/components/ui/skeleton";
import type { SpiderAxis } from "@/lib/football/spider";

const SpiderChart = dynamic(() => import("@/components/stat-spider-chart"), {
  ssr: false,
  loading: () => <Skeleton className="size-full rounded-full" aria-label="Loading chart" />,
});

/** The radar plots ranked axes only; it needs three to draw a shape. */
export function PercentileRadar({ axes, label }: { axes: SpiderAxis[]; label: string }) {
  const points = axes
    .filter((axis) => axis.percentile !== null && Number.isFinite(axis.percentile))
    .map((axis) => ({
      axis: axis.short ?? axis.label,
      label: axis.label,
      display: axis.display,
      percentile: Math.max(0, Math.min(100, axis.percentile!)),
    }));
  if (points.length < 3) return null;
  return (
    <ChartViewport size="md" className="mx-auto max-w-80">
      <SpiderChart points={points} label={label} />
    </ChartViewport>
  );
}
