"use client";

import { useState, type ReactNode } from "react";
import { Segmented } from "@/components/data/segmented";
import { Panel } from "@/components/nfl/panel";

export type PanelView = {
  id: string;
  label: ReactNode;
  /** Accessible name when the label is an icon or abbreviation. */
  title?: string;
  content: ReactNode;
};

/**
 * A panel whose body is one of a few views of the same data (Season | Career,
 * Table | Chart). Only the chosen view is mounted, so a chart loads only when
 * someone asks for it.
 */
export function SwitchPanel({
  id,
  title,
  meta,
  info,
  infoLabel,
  label,
  views,
  defaultView,
  keepMounted = false,
  className,
}: {
  /** Render every view, hiding the others, so all of it is in the page (no charts). */
  keepMounted?: boolean;
  id?: string;
  title: ReactNode;
  meta?: ReactNode;
  info?: ReactNode;
  infoLabel?: string;
  /** Names the switch, e.g. "Statistics scope". */
  label: string;
  views: PanelView[];
  defaultView?: string;
  className?: string;
}) {
  const [active, setActive] = useState(defaultView ?? views[0]?.id ?? "");
  const view = views.find((item) => item.id === active) ?? views[0];
  return (
    <Panel
      id={id}
      title={title}
      meta={meta}
      info={info}
      infoLabel={infoLabel}
      className={className}
      actions={
        views.length > 1 ? (
          <Segmented
            label={label}
            value={view?.id ?? ""}
            onValueChange={setActive}
            options={views.map(({ id: value, label: text, title: name }) => ({
              value,
              label: text,
              title: name,
            }))}
          />
        ) : undefined
      }
    >
      {keepMounted
        ? views.map((item) => (
            <div key={item.id} hidden={item.id !== view?.id} className="min-w-0">
              {item.content}
            </div>
          ))
        : view?.content}
    </Panel>
  );
}
