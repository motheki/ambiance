import { IntentLink as Link } from "@/components/intent-link";
import { EntityImage, type EntityImageKind } from "@/components/data/entity-image";
import { cn } from "@/lib/utils";

export type RankedRow = {
  key: string;
  rank?: number;
  name: string;
  href?: string;
  image?: string | null;
  imageKind?: EntityImageKind;
  detail?: string | null;
  value: string;
};

/** Compact ranked rows for leaders and polls: rank, image, name, detail, value. */
export function RankedList({
  rows,
  label,
  ranked = true,
  className,
}: {
  rows: RankedRow[];
  label: string;
  /** Off for lists of different categories, where a rank would mislead. */
  ranked?: boolean;
  className?: string;
}) {
  return (
    <ol aria-label={label} className={cn("flex flex-col", className)}>
      {rows.map((row, index) => {
        const body = (
          <>
            {ranked && (
              <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {row.rank ?? index + 1}
              </span>
            )}
            <EntityImage
              decorative
              src={row.image}
              name={row.name}
              size="sm"
              kind={row.imageKind}
            />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="font-medium text-pretty">{row.name}</span>
              {row.detail && <span className="text-xs text-muted-foreground">{row.detail}</span>}
            </span>
            <span className="shrink-0 font-semibold tabular-nums">{row.value}</span>
          </>
        );
        return (
          <li key={row.key} className="border-b border-border last:border-0">
            {row.href ? (
              <Link
                href={row.href}
                transitionTypes={["nav-forward"]}
                className="-mx-2 flex min-h-11 items-center gap-2.5 rounded-md px-2 text-sm hover:bg-accent/60"
              >
                {body}
              </Link>
            ) : (
              <div className="flex min-h-11 items-center gap-2.5 text-sm">{body}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
