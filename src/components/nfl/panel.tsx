import type { ReactNode } from "react";
import { InfoTip } from "@/components/layout/info-tip";
import { cn } from "@/lib/utils";

/**
 * The one content card of the NFL pages: a short title, an optional caveat
 * behind an info button, controls aligned to the end, then the data. Level-1
 * elevation like every on-page card; `id` makes it a section-bar target.
 */
export function Panel({
  id,
  title,
  meta,
  info,
  infoLabel,
  actions,
  headingLevel = 2,
  className,
  bodyClassName,
  children,
}: {
  id?: string;
  title: ReactNode;
  /** A short scope such as "2026 · REG", never a sentence. */
  meta?: ReactNode;
  info?: ReactNode;
  infoLabel?: string;
  actions?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  const titleId = id ? `${id}-title` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={titleId}
      data-slot="card"
      className={cn(
        "page-section flex min-w-0 flex-col gap-3 rounded-xl bg-card p-3 text-sm text-card-foreground shadow-elevation-1 ring-1 ring-foreground/10 sm:p-4",
        className,
      )}
    >
      <PanelHeader
        heading={
          <Heading id={titleId} className="text-base leading-tight font-semibold tracking-tight">
            {title}
          </Heading>
        }
        meta={meta}
        info={info}
        infoLabel={
          infoLabel ?? (typeof title === "string" ? `About ${title.toLowerCase()}` : "About")
        }
        actions={actions}
      />
      <div className={cn("flex min-w-0 flex-col gap-3", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PanelHeader({
  heading,
  meta,
  info,
  infoLabel = "About",
  actions,
}: {
  heading: ReactNode;
  meta?: ReactNode;
  info?: ReactNode;
  infoLabel?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex min-w-0 items-center gap-x-2 gap-y-0.5">
        {heading}
        {meta && <span className="text-xs whitespace-nowrap text-muted-foreground">{meta}</span>}
        {info && <InfoTip label={infoLabel}>{info}</InfoTip>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
