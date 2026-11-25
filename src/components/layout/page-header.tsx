import type { ReactNode } from "react";
import { Breadcrumbs, type Crumb } from "@/components/layout/breadcrumbs";
import { cn } from "@/lib/utils";

/**
 * Every page opens the same way: optional breadcrumb, one title, an optional
 * media slot (logo or headshot), a short meta line, and actions such as the
 * season picker aligned to the end.
 */
export function PageHeader({
  title,
  breadcrumbs,
  media,
  meta,
  actions,
  className,
  children,
}: {
  title: ReactNode;
  breadcrumbs?: Crumb[];
  media?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <header data-slot="page-header" className={cn("flex flex-col gap-3 pt-1 pb-2", className)}>
      {breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-4">
          {media}
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance sm:text-3xl">
              {title}
            </h1>
            {meta && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
                {meta}
              </div>
            )}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
      </div>
      {children}
    </header>
  );
}
