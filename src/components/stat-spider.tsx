"use client";
import dynamic from "next/dynamic";
import { ChartViewport } from "@/components/chart-viewport";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const SpiderChart = dynamic(() => import("@/components/stat-spider-chart"), {
  ssr: false,
  loading: () => <Skeleton className="size-full" aria-label="Loading chart" />,
});

export type SpiderAxis = {
  key: string;
  /** Full statistic name, used in the table and tooltip. */
  label: string;
  /** Optional compact name for the chart's angle axis. */
  short?: string;
  /** Formatted observed value. */
  display: string;
  /** 0–100 among peers with higher-is-better already applied; null when unranked. */
  percentile: number | null;
  /** Why an axis is unranked, or how to read it. */
  note?: string;
};

/** Percentile profile against peers. The chart plots ranked axes only; the table
 * keeps every axis so an unranked statistic is visible rather than drawn as zero. */
export function StatSpider({
  title,
  description,
  comparison,
  axes,
}: {
  title: string;
  description: string;
  /** The peer population, e.g. "NFL quarterbacks, 2025 regular season". */
  comparison: string;
  axes: SpiderAxis[];
}) {
  const points = axes
    .filter((axis) => axis.percentile !== null && Number.isFinite(axis.percentile))
    .map((axis) => ({
      axis: axis.short ?? axis.label,
      label: axis.label,
      display: axis.display,
      percentile: Math.max(0, Math.min(100, axis.percentile!)),
    }));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="grid items-center gap-6 lg:grid-cols-2">
        {points.length >= 3 ? (
          <ChartViewport className="h-80 w-full">
            <SpiderChart points={points} label={title} />
          </ChartViewport>
        ) : (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>Not enough ranked statistics</EmptyTitle>
              <EmptyDescription>
                A percentile profile needs at least three statistics with a qualifying sample.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        )}
        <Table>
          <TableCaption>Percentile rank among {comparison} · 100 is best</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Statistic</TableHead>
              <TableHead className="text-right">Value</TableHead>
              <TableHead className="text-right">Percentile</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {axes.map((axis) => (
              <TableRow key={axis.key}>
                <TableCell>
                  {axis.label}
                  {axis.note && (
                    <span className="block text-xs text-muted-foreground">{axis.note}</span>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{axis.display}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {axis.percentile === null ? "—" : Math.round(axis.percentile)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
