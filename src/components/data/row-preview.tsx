"use client";

import { useState, type ReactNode } from "react";

/** Row counts with a matching `[data-preview-rows]` rule in globals.css. */
export type PreviewRows = 10;

/**
 * Shows the first rows of a long server-rendered table and a toggle for the
 * rest. Rows stay in the DOM (hidden by CSS), so nothing is refetched and the
 * table keeps its column widths when expanded.
 */
export function RowPreview({
  count,
  rows = 10,
  noun,
  children,
}: {
  count: number;
  rows?: PreviewRows;
  noun: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const long = count > rows;
  return (
    <div data-preview-rows={long && !open ? rows : undefined} className="flex min-w-0 flex-col">
      {children}
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="mt-1 inline-flex min-h-9 items-center self-start rounded-md px-2 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {open ? "Show fewer" : `All ${count} ${noun}`}
        </button>
      )}
    </div>
  );
}
