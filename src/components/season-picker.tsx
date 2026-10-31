"use client";
import { useRouter } from "next/navigation";
import { useId, useTransition } from "react";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
export function SeasonPicker({
  pathname,
  seasons,
  selected,
}: {
  pathname: string;
  seasons: number[];
  selected?: number;
}) {
  const router = useRouter();
  const id = useId();
  const [pending, startTransition] = useTransition();
  const values = [
    ...new Set([...(selected ? [selected] : []), ...seasons]),
  ].sort((a, b) => b - a);
  if (values.length <= 1) {
    return (
      <p className="flex min-h-11 items-center gap-2 text-sm">
        <span className="text-muted-foreground">Season</span>
        <span className="font-medium">{values[0] ?? "Unavailable"}</span>
      </p>
    );
  }
  return (
    <FieldGroup className="w-48 max-w-full shrink-0">
      <Field orientation="horizontal">
        <FieldLabel htmlFor={id}>Season</FieldLabel>
        <NativeSelect
          id={id}
          value={selected ?? ""}
          disabled={pending || !values.length}
          onChange={(e) =>
            startTransition(() =>
              router.push(`${pathname}?season=${e.target.value}`, {
                transitionTypes: ["nav-lateral"],
              }),
            )
          }
        >
          {!selected && (
            <NativeSelectOption value="">Latest available</NativeSelectOption>
          )}
          {values.map((year) => (
            <NativeSelectOption key={year} value={year}>
              {year}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {pending && (
          <span role="status" className="text-xs text-muted-foreground">
            Loading…
          </span>
        )}
      </Field>
    </FieldGroup>
  );
}
