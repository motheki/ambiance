import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { IntentLink as Link } from "@/components/intent-link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { EntityAvatar, PageHeading } from "@/components/nfl-shared";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { SearchTypeahead } from "@/components/search/typeahead";
import { cfbHref, cfbSeasonValue, cfbTeamHref, retrievedText } from "@/components/cfb-ui";

export type CfbPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** `today` is the cached UTC date: an uncached clock read would make every
 * prerender of these routes unstable. */
export async function readCfbSeason(
  searchParams: CfbPageProps["searchParams"],
  today: Promise<string> | string,
) {
  try {
    return cfbSeasonValue((await searchParams).season, new Date(await today));
  } catch {
    notFound();
  }
}

export function CfbHeading({ title, children }: { title: string; children?: ReactNode }) {
  return <PageHeading title={title}>{children}</PageHeading>;
}

export function CfbLoading({ title }: { title: string }) {
  return (
    <div data-testid="cfb-loading">
      <PageSkeleton label={`Loading ${title}`} />
    </div>
  );
}

export function CfbUnavailable({ title }: { title: string }) {
  return (
    <section className="flex flex-col gap-6" data-testid="cfb-data-error">
      <CfbHeading title={title} />
      <Alert>
        <AlertTitle>Data is temporarily unavailable</AlertTitle>
        <AlertDescription>Please try again shortly.</AlertDescription>
      </Alert>
    </section>
  );
}

/** Section links shared by the landing, leaders and search pages. */
export function CfbNavigation({ season }: { season: number }) {
  return (
    <nav aria-label="College football sections" className="flex flex-wrap gap-2">
      {[
        { href: cfbHref(season), label: "Rankings & conferences" },
        { href: cfbHref(season, "/leaders"), label: "Stat leaders" },
      ].map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          transitionTypes={["nav-lateral"]}
          className="inline-flex min-h-11 items-center rounded-lg border border-input bg-card px-4 text-sm font-medium hover:bg-accent"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

/** Suggests players and teams while typing; a GET form without JavaScript. */
export function CfbSearchForm({ season, query = "" }: { season: number; query?: string }) {
  return (
    <SearchTypeahead
      league="college"
      label="Find a college player or team"
      placeholder="Find a player or team…"
      defaultValue={query}
      hiddenFields={{ season }}
      className="max-w-md"
    />
  );
}

export function CfbRank({ rank }: { rank: number | null | undefined }) {
  if (typeof rank !== "number") return null;
  return (
    <Badge variant="outline" className="tabular-nums">
      <span className="sr-only">Ranked </span>#{rank}
    </Badge>
  );
}

export function CfbTeamLink({
  team,
  season,
  linked = true,
}: {
  team: {
    teamId: string;
    name: string;
    logo?: string | null;
    rank?: number | null;
  };
  season: number;
  linked?: boolean;
}) {
  const body = (
    <>
      <EntityAvatar decorative name={team.name} src={team.logo} />
      <span>{team.name}</span>
      <CfbRank rank={team.rank} />
    </>
  );
  return linked ? (
    <Link
      href={cfbTeamHref(team.teamId, season)}
      transitionTypes={["nav-forward"]}
      className="flex min-h-11 w-fit items-center gap-3 font-medium hover:underline"
    >
      {body}
    </Link>
  ) : (
    <span className="flex min-h-11 w-fit items-center gap-3">{body}</span>
  );
}

/** Every college page states where its numbers came from and when. */
export function CfbProvenance({
  retrievedAt,
  children,
}: {
  retrievedAt: number;
  children?: ReactNode;
}) {
  return (
    <p data-testid="cfb-provenance" className="text-xs text-muted-foreground">
      {children}
      {children ? " " : ""}Source: sportsdataverse — ESPN box scores, rosters and rankings, with
      cfbfastR / CollegeFootballData release data for schedules and membership. Retrieved{" "}
      <time dateTime={new Date(retrievedAt).toISOString()}>{retrievedText(retrievedAt)}</time>. A
      dash means unavailable, not zero.
    </p>
  );
}
