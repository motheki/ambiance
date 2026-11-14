"use client";
import { useId, useState, type CSSProperties } from "react";
import dynamic from "next/dynamic";
import type { GameProfile, NflGame, NflTeam } from "@/lib/nfl-types";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  FilterSelect,
  FilterSelectOption,
} from "@/components/ui/filter-select";
import { Skeleton } from "@/components/ui/skeleton";
import { NoData } from "@/components/nfl-shared";
import { hexColor, teamName, number } from "@/components/nfl-ui";
import { ChartViewport } from "@/components/chart-viewport";
import { orderMetrics } from "@/components/nfl-order";
import { metricLabel } from "@/lib/football/position-metrics";
const ComparisonChart = dynamic(
  () => import("@/components/nfl-comparison-chart"),
  {
    ssr: false,
    loading: () => <Skeleton className="h-56 w-full" />,
  },
);
export function GameComparison({
  profile,
}: {
  profile: {
    teamStats: GameProfile["teamStats"];
    teams: Pick<NflTeam, "id" | "name" | "abbreviation" | "color">[];
    game: Pick<NflGame, "awayTeam" | "homeTeam">;
  };
}) {
  const controlId = useId();
  const colors = [profile.game.awayTeam, profile.game.homeTeam].map(
    (id) =>
      hexColor(profile.teams.find((t) => t.id === id)?.color) ??
      "var(--chart-2)",
  );
  const choices = [
    ...new Map(
      profile.teamStats.flatMap((t) =>
        orderMetrics(t.metrics)
          .filter((m) => m.value !== null && Number.isFinite(m.value))
          .map((m) => [`${m.category}:${m.key}`, m] as const),
      ),
    ).entries(),
  ];
  const [selected, setSelected] = useState<string>(choices[0]?.[0] ?? "");
  const metric = choices.find(([key]) => key === selected) ?? choices[0];
  const rows = [profile.game.awayTeam, profile.game.homeTeam].map(
    (id, index) => {
      const t = profile.teams.find((team) => team.id === id);
      return {
        label: t?.abbreviation ?? teamName(id, profile.teams),
        value:
          profile.teamStats
            .find((s) => s.teamId === id)
            ?.metrics.find((m) => `${m.category}:${m.key}` === metric?.[0])
            ?.value ?? null,
        color: index === 0 ? "var(--away-chart)" : "var(--home-chart)",
      };
    },
  );
  return (
    <Card
      style={
        {
          "--away-chart": `color-mix(in srgb, ${colors[0]} 55%, var(--foreground))`,
          "--home-chart": `color-mix(in srgb, ${colors[1]} 55%, var(--foreground))`,
        } as CSSProperties
      }
    >
      <CardHeader>
        <CardTitle>
          <h2>Head to head</h2>
        </CardTitle>
        <CardDescription>Available team box-score metrics</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {metric ? (
          <>
            {choices.length > 1 ? (
              <FieldGroup>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={controlId}>Team statistic</FieldLabel>
                  <FilterSelect
                    id={controlId}
                    value={metric[0]}
                    onValueChange={(value) => setSelected(value)}
                  >
                    {choices.map(([key, m]) => (
                      <FilterSelectOption value={key} key={key}>
                        {metricLabel(m)}
                      </FilterSelectOption>
                    ))}
                  </FilterSelect>
                </Field>
              </FieldGroup>
            ) : (
              <p className="text-sm font-medium">{metricLabel(metric[1])}</p>
            )}
            <ChartViewport className="h-56 w-full">
              <ComparisonChart rows={rows} label={metricLabel(metric[1])} />
            </ChartViewport>
            <dl className="grid grid-cols-2 gap-6">
              {rows.map((r, i) => (
                <div key={i}>
                  <dt className="text-sm text-muted-foreground">
                    {r.label} · {metricLabel(metric[1])}
                  </dt>
                  <dd className="text-2xl font-semibold tabular-nums">
                    {number(r.value)}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        ) : (
          <NoData
            title="Team comparison unavailable"
            detail="Numeric box-score statistics have not been imported for this game."
          />
        )}
      </CardContent>
    </Card>
  );
}
