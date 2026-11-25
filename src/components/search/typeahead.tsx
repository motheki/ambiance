"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId } from "react";
import { Search } from "lucide-react";
import { useAsyncOptions } from "@ui-sdk/react/async-options";
import {
  Autocomplete,
  AutocompleteContent,
  AutocompleteEmpty,
  AutocompleteInput,
  AutocompleteItem,
  AutocompleteLabel,
  AutocompleteList,
} from "@ui-sdk/react/autocomplete";
import {
  fetchSuggestions,
  searchPageHref,
  SUGGEST_MIN_LENGTH,
  type SuggestLeague,
} from "@/components/search/suggest";
import { SuggestionRow, suggestionValue } from "@/components/search/suggestion-row";
import { cn } from "@/lib/utils";

export const SUGGEST_DEBOUNCE_MS = 150;

/**
 * Search field that suggests players and teams as you type. Choosing a
 * suggestion opens it; Enter with nothing highlighted submits the form to the
 * league's full search page. Works as a plain GET form without JavaScript.
 */
export function SearchTypeahead({
  league = "all",
  label = "Search players and teams",
  placeholder = "Search players and teams…",
  defaultValue = "",
  hiddenFields,
  className,
}: {
  league?: SuggestLeague;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  /** Extra GET fields for the fallback search, e.g. a season. */
  hiddenFields?: Record<string, string | number | undefined>;
  className?: string;
}) {
  const router = useRouter();
  const fieldId = useId();
  const results = useAsyncOptions(
    (query, { signal }) => fetchSuggestions(query, league, { signal }),
    {
      debounce: SUGGEST_DEBOUNCE_MS,
    },
  );
  const action = searchPageHref("", league).split("?")[0];
  return (
    <form
      role="search"
      action={action}
      method="get"
      className={cn("relative w-full", className)}
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget);
        if (String(data.get("q") ?? "").trim().length < SUGGEST_MIN_LENGTH) {
          event.preventDefault();
          return;
        }
        event.preventDefault();
        const params = new URLSearchParams();
        for (const [key, value] of data)
          if (typeof value === "string" && value) params.set(key, value);
        router.push(`${action}?${params}`, { transitionTypes: ["nav-forward"] });
      }}
    >
      {Object.entries(hiddenFields ?? {}).map(([name, value]) =>
        value === undefined ? null : <input key={name} type="hidden" name={name} value={value} />,
      )}
      <Autocomplete
        name="q"
        defaultValue={defaultValue}
        filter={false}
        status={results.status}
        onValueChange={(value) => results.setQuery(value)}
        announcement={(change) =>
          change.type === "results"
            ? `${change.count} ${change.count === 1 ? "suggestion" : "suggestions"}`
            : null
        }
      >
        <AutocompleteLabel className="sr-only">{label}</AutocompleteLabel>
        <div className="search-field" data-search-field={fieldId}>
          <Search aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          <AutocompleteInput
            type="search"
            placeholder={placeholder}
            maxLength={64}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="search"
            className="search-input"
          />
        </div>
        <AutocompleteContent
          anchor={`[data-search-field="${fieldId}"]`}
          sideOffset={6}
          align="start"
          className="search-popover surface-glass"
        >
          <AutocompleteEmpty className="px-3 py-2 text-sm text-muted-foreground">
            {(state) =>
              state.query.trim().length < SUGGEST_MIN_LENGTH ||
              state.loading ||
              results.items.length > 0
                ? null
                : "No matching players or teams. Press Enter to search."
            }
          </AutocompleteEmpty>
          <AutocompleteList className="flex flex-col">
            {results.items.map((suggestion) => (
              <AutocompleteItem
                key={suggestionValue(suggestion)}
                value={suggestionValue(suggestion)}
                label={suggestion.name}
                render={<Link href={suggestion.href} transitionTypes={["nav-forward"]} />}
                className="search-option"
              >
                <SuggestionRow suggestion={suggestion} showLeague={league === "all"} />
              </AutocompleteItem>
            ))}
          </AutocompleteList>
        </AutocompleteContent>
      </Autocomplete>
    </form>
  );
}
