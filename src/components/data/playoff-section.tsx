import type { ReactNode } from "react";
import { BracketView } from "@/components/data/bracket";
import { Section } from "@/components/layout/section";
import type { Bracket, BracketRound } from "@/lib/football/bracket";

/**
 * The "Playoffs" block of a games page: the bracket, or one line saying why
 * there is none to show yet.
 */
export function PlayoffSection({
  bracket,
  rounds,
  label,
  empty,
}: {
  bracket: Bracket | null;
  /** Every round the bracket was built with. */
  rounds: BracketRound[];
  /** Names the bracket for assistive technology: "2025 NFL playoff bracket". */
  label: string;
  empty: ReactNode;
}) {
  return (
    <Section
      id="playoffs"
      title="Playoffs"
      description={bracket?.champion ? `Champion: ${bracket.champion.name}` : undefined}
    >
      {bracket ? (
        <BracketView bracket={bracket} rounds={rounds} label={label} />
      ) : (
        <p className="text-sm text-muted-foreground">{empty}</p>
      )}
    </Section>
  );
}
