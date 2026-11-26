import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * A titled block of a page. `id` makes it a section-bar target; the root's
 * scroll padding keeps its heading clear of the sticky header and section bar.
 */
export function Section({
  id,
  title,
  description,
  actions,
  headingLevel = 2,
  className,
  children,
}: {
  id?: string;
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
  children: ReactNode;
}) {
  const Heading = `h${headingLevel}` as "h2" | "h3";
  return (
    <section
      id={id}
      aria-labelledby={id && title ? `${id}-title` : undefined}
      className={cn("page-section flex min-w-0 flex-col gap-4", className)}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title && (
              <Heading
                id={id ? `${id}-title` : undefined}
                className={cn(
                  "font-semibold tracking-tight",
                  headingLevel === 2 ? "text-lg" : "text-base",
                )}
              >
                {title}
              </Heading>
            )}
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}
