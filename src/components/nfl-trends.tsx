"use client";
import dynamic from "next/dynamic";
import { useId, useState } from "react";
import { hasChartData, number, type TrendSeries } from "@/components/nfl-ui";
import { NoData } from "@/components/nfl-shared";
import { ChartViewport } from "@/components/chart-viewport";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
  CardDescription,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  FilterSelect,
  FilterSelectOption,
} from "@/components/ui/filter-select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableCaption,
} from "@/components/ui/table";
const TrendChart = dynamic(() => import("@/components/nfl-trend-chart"), {
  ssr: false,
  loading: () => (
    <Skeleton className="h-64 w-full" aria-label="Loading chart" />
  ),
});
export function NflTrends({
  title,
  series,
  description,
}: {
  title: string;
  series: TrendSeries[];
  description: string;
}) {
  const id = useId();
  const available = series.filter((s) => hasChartData(s.points));
  const [selected, setSelected] = useState(available[0]?.key ?? "");
  const active = available.find((s) => s.key === selected) ?? available[0];
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {active ? (
          <>
            {available.length > 1 ? (
              <FieldGroup>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={id}>{title} metric</FieldLabel>
                  <FilterSelect
                    id={id}
                    value={active.key}
                    onValueChange={(value) => setSelected(value)}
                  >
                    {available.map((s) => (
                      <FilterSelectOption key={s.key} value={s.key}>
                        {s.label}
                      </FilterSelectOption>
                    ))}
                  </FilterSelect>
                </Field>
              </FieldGroup>
            ) : (
              <p className="text-sm font-medium">{active.label}</p>
            )}
            <ChartViewport>
              <TrendChart points={active.points} label={active.label} />
            </ChartViewport>
            <details>
              <summary className="min-h-11 w-fit cursor-pointer py-3 text-sm text-muted-foreground">
                View chart data
              </summary>
              <Table>
                <TableCaption>
                  {title} · {active.label}
                </TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead>Period</TableHead>
                    <TableHead className="text-right">{active.label}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {active.points.map((p, i) => (
                    <TableRow key={`${p.label}-${i}`}>
                      <TableCell>{p.label}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {number(p.value)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </details>
          </>
        ) : (
          <NoData
            title="Trend not available"
            detail="No numeric observations are available for this view yet."
          />
        )}
      </CardContent>
    </Card>
  );
}
