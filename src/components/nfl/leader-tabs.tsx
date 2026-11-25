"use client";

import type { ReactNode } from "react";
import { Tabs, TabsIndicator, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";

/** Category tabs over server-rendered leader boards; one category shows at a time. */
export function LeaderTabs({
  groups,
  label = "Statistic category",
}: {
  groups: { id: string; label: string; content: ReactNode }[];
  label?: string;
}) {
  return (
    <Tabs defaultValue={groups[0]?.id} className="flex flex-col gap-3">
      <div className="no-scrollbar -mx-1 overflow-x-auto px-1">
        <TabsList
          aria-label={label}
          className="relative isolate inline-flex min-w-full gap-1 border-b border-border"
        >
          {groups.map((group) => (
            <TabsTab
              key={group.id}
              value={group.id}
              className="inline-flex h-10 items-center px-3 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-selected:text-foreground"
            >
              {group.label}
            </TabsTab>
          ))}
          <TabsIndicator className="absolute bottom-[-1px] left-(--active-tab-left) h-0.5 w-(--active-tab-width) rounded-full bg-foreground motion-safe:transition-[left,width] motion-safe:duration-150" />
        </TabsList>
      </div>
      {groups.map((group) => (
        <TabsPanel key={group.id} value={group.id} className="outline-none">
          {group.content}
        </TabsPanel>
      ))}
    </Tabs>
  );
}
