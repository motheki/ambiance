"use client";

import { useId, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterSelect, FilterSelectOption } from "@/components/ui/filter-select";
import { Segmented } from "@/components/data/segmented";
import { cfbSectionHref } from "@/components/cfb-ui";

export type WeekOption = { value: string; label: string };

/**
 * Previous, next and a week menu, plus the FBS | FCS switch. Each choice is a
 * navigation (kept in ?week= and ?division=), so the scoreboard renders on the
 * server and Back returns to the previous week.
 */
export function CfbWeekPicker({
  season,
  weeks,
  selected,
  division,
}: {
  season: number;
  weeks: WeekOption[];
  selected: string;
  division: "fbs" | "fcs";
}) {
  const id = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const index = weeks.findIndex((week) => week.value === selected);
  const go = (week: string, next = division) =>
    startTransition(() =>
      router.push(
        cfbSectionHref("games", season, {
          week,
          division: next === "fcs" ? "fcs" : undefined,
        }),
        { transitionTypes: ["nav-lateral"], scroll: false },
      ),
    );
  return (
    <div aria-busy={pending} className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex items-center gap-1">
        <Button
          variant="outline"
          size="icon-sm"
          className="size-9"
          aria-label="Previous week"
          disabled={index <= 0}
          onClick={() => go(weeks[index - 1].value)}
        >
          <ChevronLeft aria-hidden="true" />
        </Button>
        <label htmlFor={id} className="sr-only">
          Week
        </label>
        <FilterSelect id={id} value={selected} onValueChange={go} className="min-h-9 w-40 py-1.5">
          {weeks.map((week) => (
            <FilterSelectOption key={week.value} value={week.value}>
              {week.label}
            </FilterSelectOption>
          ))}
        </FilterSelect>
        <Button
          variant="outline"
          size="icon-sm"
          className="size-9"
          aria-label="Next week"
          disabled={index < 0 || index >= weeks.length - 1}
          onClick={() => go(weeks[index + 1].value)}
        >
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
      <Segmented
        label="Subdivision"
        value={division}
        onValueChange={(value) => go(selected, value)}
        options={[
          { value: "fbs", label: "FBS", title: "Games with an FBS team" },
          { value: "fcs", label: "FCS", title: "Games with an FCS team" },
        ]}
      />
    </div>
  );
}
