"use client";

import { useState, type ReactNode } from "react";
import { Segmented } from "@/components/data/segmented";

export type FilterGroup = {
  id: string;
  label: string;
  title?: string;
  /** Rows in the group. Under "All", a group longer than the preview is cut to its top rows. */
  count?: number;
  content: ReactNode;
};
/** Rows each group shows under "All"; keep in step with `[data-preview]` in globals.css. */
export const PREVIEW_ROWS = 4;

/**
 * "All" plus one choice per group over server-rendered sections. Each section
 * is rendered once; the filter only hides the others. Under "All", long groups
 * show their top rows and a button that switches to the whole group.
 */
export function GroupFilter({
  label,
  groups,
  allLabel = "All",
}: {
  label: string;
  groups: FilterGroup[];
  allLabel?: string;
}) {
  const [filter, setFilter] = useState("ALL");
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {groups.length > 1 && (
        <div className="no-scrollbar -mx-1 overflow-x-auto px-1 py-0.5">
          <Segmented
            label={label}
            value={filter}
            onValueChange={setFilter}
            options={[
              { value: "ALL", label: allLabel },
              ...groups.map((group) => ({
                value: group.id,
                label: group.label,
                title: group.title,
              })),
            ]}
          />
        </div>
      )}
      {groups.map((group) => {
        const preview = filter === "ALL" && (group.count ?? 0) > PREVIEW_ROWS;
        return (
          <div
            key={group.id}
            hidden={filter !== "ALL" && filter !== group.id}
            data-preview={preview || undefined}
            className="min-w-0"
          >
            {group.content}
            {preview && (
              <button
                type="button"
                onClick={() => setFilter(group.id)}
                className="mt-1 inline-flex min-h-9 items-center self-start rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                All {group.count} · {group.label}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
