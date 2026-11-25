import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Text-free placeholder shaped like a page: header, a stat row and a large
 * block. Holding no words, it can never show through as a second text layer
 * during a transition; the status is for screen readers only.
 */
export function PageSkeleton({
  label = "Loading",
  header = true,
  className,
}: {
  label?: string;
  header?: boolean;
  className?: string;
}) {
  return (
    <section
      data-testid="page-skeleton"
      aria-label={label}
      aria-busy="true"
      className={cn("flex flex-col gap-6", className)}
    >
      <p role="status" className="sr-only">
        {label}…
      </p>
      {header && (
        <div aria-hidden="true" className="flex flex-col gap-3 pt-1 pb-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-8 w-72 max-w-full" />
        </div>
      )}
      <div aria-hidden="true" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
        <Skeleton className="h-16" />
      </div>
      <Skeleton aria-hidden="true" className="h-72 w-full" />
    </section>
  );
}
