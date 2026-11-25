import { cn } from "@/lib/utils";

/** "W11", or a marked "POST" for the postseason, whose week numbers restart. */
export function CfbWeekLabel({
  seasonType,
  week,
  className,
}: {
  seasonType: "regular" | "postseason";
  week: number | null;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums", className)}
    >
      {seasonType === "postseason" ? (
        <abbr
          title="Postseason"
          className="rounded-[4px] bg-secondary px-1 text-[0.625rem] leading-4 font-semibold tracking-wide text-foreground no-underline ring-1 ring-input"
        >
          POST
        </abbr>
      ) : (
        <span>W{week ?? "—"}</span>
      )}
    </span>
  );
}

/** Home "vs", away "@", neutral site "N". */
export function SiteMark({ site }: { site: "home" | "away" | "neutral" }) {
  return (
    <abbr
      title={site === "home" ? "Home" : site === "away" ? "Away" : "Neutral site"}
      className="w-5 shrink-0 text-xs text-muted-foreground no-underline"
    >
      {site === "away" ? "@" : site === "neutral" ? "N" : "vs"}
    </abbr>
  );
}
