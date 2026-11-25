import { IntentLink as Link } from "@/components/intent-link";
import { PageHeader } from "@/components/layout/page-header";
import { Section } from "@/components/layout/section";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { DataReveal } from "@/components/page-transition";
import { SearchTypeahead } from "@/components/search/typeahead";
import { SuggestionRow } from "@/components/search/suggestion-row";
import { searchPageHref, type Suggestion } from "@/components/search/suggest";
import { getSuggestions } from "@/lib/search-server";

export const metadata = { title: "Search" };
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const LEAGUES = [
  { id: "nfl", label: "NFL", more: "All NFL players" },
  { id: "college", label: "College", more: "All college players" },
] as const;

/** Results across both leagues, for a search submitted with no suggestion chosen. */
async function Results({ searchParams }: Props) {
  const raw = (await searchParams).q;
  const query = (typeof raw === "string" ? raw : "").trim().slice(0, 64);
  // Each league is asked separately, so one league's matches never crowd out the other's.
  let suggestions: Suggestion[] = [];
  let failed = false;
  if (query)
    try {
      const results = await Promise.all(
        LEAGUES.map((league) => getSuggestions({ q: query, league: league.id, limit: 8 })),
      );
      suggestions = results.flatMap((result) => result.suggestions);
    } catch {
      failed = true;
    }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Search" meta={query ? `Players and teams matching “${query}”` : undefined}>
        <SearchTypeahead
          league="all"
          label="Search NFL and college players and teams"
          placeholder="Search players and teams…"
          defaultValue={query}
        />
      </PageHeader>
      {failed ? (
        <p className="text-sm text-muted-foreground">Search is unavailable right now.</p>
      ) : (
        query &&
        LEAGUES.map((league) => {
          const rows = suggestions.filter((s) => s.league === league.id);
          return (
            <Section
              key={league.id}
              title={league.label}
              actions={
                <Link
                  href={searchPageHref(query, league.id)}
                  className="text-sm text-muted-foreground hover:text-foreground hover:underline"
                >
                  {league.more}
                </Link>
              }
            >
              {rows.length ? (
                <ul className="flex flex-col divide-y divide-border rounded-lg border border-border bg-card">
                  {rows.map((s) => (
                    <li key={`${s.kind}:${s.id}`}>
                      <Link
                        href={s.href}
                        transitionTypes={["nav-forward"]}
                        className="flex min-h-12 items-center gap-3 px-3 py-2 hover:bg-accent"
                      >
                        <SuggestionRow suggestion={s} showLeague={false} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No matching players or teams</p>
              )}
            </Section>
          );
        })
      )}
    </div>
  );
}

export default function SearchPage(props: Props) {
  return (
    <DataReveal fallback={<PageSkeleton />}>
      <Results {...props} />
    </DataReveal>
  );
}
