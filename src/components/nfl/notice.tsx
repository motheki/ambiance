import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { InfoTip } from "@/components/layout/info-tip";
import type { Coverage, SeasonFallback } from "@/lib/nfl-types";

/** One line, not a banner: what is different about this view, with detail on request. */
export function Notice({
  children,
  info,
  infoLabel = "Details",
}: {
  children: ReactNode;
  info?: ReactNode;
  infoLabel?: string;
}) {
  return (
    <p
      role="note"
      className="inline-flex w-fit max-w-full items-center gap-1.5 rounded-md border border-border bg-card/60 py-0.5 pr-1 pl-2 text-xs text-muted-foreground"
    >
      <CircleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="min-w-0">{children}</span>
      {info ? <InfoTip label={infoLabel}>{info}</InfoTip> : <span className="w-1" />}
    </p>
  );
}

export function SeasonFallbackNotice({ value }: { value?: SeasonFallback }) {
  if (!value) return null;
  return (
    <Notice>
      Showing {value.selected}; no {value.requested} records
    </Notice>
  );
}

/** Before 1999 some regular-season games have no box score, so totals are partial. */
export function partialBoxScores(coverage: Coverage[] = []) {
  const regular = coverage.find((entry) => entry.seasonType === 2);
  if (
    !regular ||
    regular.season >= 1999 ||
    !regular.importedGames ||
    !regular.gamesWithBoxscore ||
    regular.gamesWithBoxscore >= regular.importedGames
  )
    return null;
  return regular;
}

export function BoxScoreNotice({ coverage }: { coverage?: Coverage[] }) {
  const regular = partialBoxScores(coverage);
  if (!regular) return null;
  return (
    <Notice
      infoLabel="About partial statistics"
      info={
        <>
          Box scores exist for {regular.gamesWithBoxscore} of {regular.importedGames} regular-season
          games in {regular.season}. Totals, games played and records count recorded games only.
        </>
      }
    >
      Partial {regular.season} statistics · {regular.gamesWithBoxscore} of {regular.importedGames}{" "}
      games
    </Notice>
  );
}
