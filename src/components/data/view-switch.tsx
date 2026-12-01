"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Segmented } from "@/components/data/segmented";
import { cn } from "@/lib/utils";

export type SwitchView = {
  id: string;
  label: ReactNode;
  title?: string;
  content: ReactNode;
};

/**
 * One of a few server-rendered views (FBS | FCS, a position group) behind a
 * compact switch, outside any card. Every view stays in the page, hidden, so
 * anchors and find-in-page keep working. With `param`, the choice is kept in
 * the URL without adding a history entry.
 */
export function ViewSwitch({
  label,
  views,
  defaultView,
  param,
  actions,
  className,
}: {
  label: string;
  views: SwitchView[];
  defaultView?: string;
  param?: string;
  /** Extra controls on the switch's row, aligned to the end. */
  actions?: ReactNode;
  className?: string;
}) {
  const [active, setActive] = useState(defaultView ?? views[0]?.id ?? "");
  // `views` is a new array each render; only the first id decides the URL.
  const first = views[0]?.id;
  useEffect(() => {
    if (!param) return;
    const url = new URL(location.href);
    if ((url.searchParams.get(param) ?? first) === active) return;
    if (active === first) url.searchParams.delete(param);
    else url.searchParams.set(param, active);
    history.replaceState(history.state, "", `${url.pathname}${url.search}${url.hash}`);
  }, [active, param, first]);
  const current = views.find((view) => view.id === active) ?? views[0];
  return (
    <div className={cn("flex min-w-0 flex-col gap-3", className)}>
      {(views.length > 1 || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {views.length > 1 ? (
            <div className="no-scrollbar -mx-1 max-w-full overflow-x-auto px-1 py-0.5">
              <Segmented
                label={label}
                value={current?.id ?? ""}
                onValueChange={setActive}
                options={views.map(({ id, label: text, title }) => ({
                  value: id,
                  label: text,
                  title,
                }))}
              />
            </div>
          ) : (
            <span />
          )}
          {actions}
        </div>
      )}
      {views.map((view) => (
        <div key={view.id} hidden={view.id !== current?.id} className="min-w-0">
          {view.content}
        </div>
      ))}
    </div>
  );
}
