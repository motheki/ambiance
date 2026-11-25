import { EntityImage } from "@/components/data/entity-image";
import type { Suggestion } from "@/components/search/suggest";

export const suggestionValue = (s: Suggestion) => `${s.league}:${s.kind}:${s.id}`;

/** One result line: image, name, detail, and which league it belongs to. */
export function SuggestionRow({
  suggestion: s,
  showLeague,
}: {
  suggestion: Suggestion;
  showLeague: boolean;
}) {
  return (
    <>
      <EntityImage
        decorative
        src={s.image}
        name={s.name}
        size="sm"
        kind={s.kind === "team" ? "logo" : "headshot"}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{s.name}</span>
        {s.detail && <span className="truncate text-xs text-muted-foreground">{s.detail}</span>}
      </span>
      {showLeague && (
        <span className="shrink-0 rounded-sm border border-border px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
          {s.league === "nfl" ? "NFL" : "College"}
        </span>
      )}
    </>
  );
}
