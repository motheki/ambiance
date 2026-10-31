import "server-only";

import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { getNflDataset } from "@/lib/nfl-server";
import type { NflDataset } from "@/lib/nfl-types";
import { NFL_APP_SEASONS, parseNflSeason } from "@/lib/nflread";

export type NflPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export function NflSourceControls({ season }: { season?: number }) {
  const query = season === undefined ? "" : `?season=${season}`;
  return (
    <nav
      aria-label="Data transparency"
      data-testid="nfl-source-controls"
      className="flex flex-wrap gap-3"
    >
      <Link
        href={`/sources${query}`}
        className={buttonVariants({ variant: "outline" })}
      >
        Data sources
      </Link>
      <Link
        href={`/methodology${query}`}
        className={buttonVariants({ variant: "ghost" })}
      >
        How the numbers work
      </Link>
    </nav>
  );
}

export function NflSeasonLinks({
  pathname,
  seasons = NFL_APP_SEASONS,
  selected,
}: {
  pathname: string;
  seasons?: readonly number[];
  selected?: number;
}) {
  return (
    <nav aria-label="NFL seasons" className="flex flex-wrap items-center gap-3">
      <span className="text-sm text-muted-foreground">Season</span>
      {seasons.map((season) => (
        <Link
          key={season}
          href={`${pathname}?season=${season}`}
          aria-current={selected === season ? "page" : undefined}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          {season}
        </Link>
      ))}
    </nav>
  );
}

export function NflHeading({ title }: { title: string }) {
  return (
    <header className="flex flex-col gap-3 py-4 sm:py-8">
      <p className="text-xs tracking-widest text-muted-foreground uppercase">
        Public NFL data
      </p>
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
        {title}
      </h1>
    </header>
  );
}

export function NflLoading({ title }: { title?: string }) {
  return (
    <div data-testid="nfl-loading" className="flex flex-col gap-6">
      {title && <NflHeading title={title} />}
      <p role="status" className="text-sm text-muted-foreground">
        Loading the published NFL snapshot…
      </p>
      <div aria-hidden="true" className="grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
        <Skeleton className="h-40" />
      </div>
      <NflSourceControls />
    </div>
  );
}

function NflUnavailable({
  failed,
  title,
  season,
}: {
  failed: boolean;
  title?: string;
  season?: number;
}) {
  return (
    <div
      data-testid={failed ? "nfl-data-error" : "nfl-empty"}
      className="flex flex-col gap-6"
    >
      {title && <NflHeading title={title} />}
      {failed ? (
        <Alert variant="destructive">
          <AlertTitle>NFL data is temporarily unavailable</AlertTitle>
          <AlertDescription>
            We could not load the published snapshot. Try again later or explore
            another season. No substitute statistics are displayed.
          </AlertDescription>
        </Alert>
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No published snapshot available</EmptyTitle>
            <EmptyDescription>
              {season === undefined
                ? "NFL data has not been published yet."
                : `No published dataset is available for ${season}.`}{" "}
              This does not mean that no games or players exist. We do not
              substitute another season or invented statistics.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Link
              href="https://github.com/nflverse/nflverse-data"
              className={buttonVariants({ variant: "outline" })}
            >
              Browse public NFLverse data
            </Link>
          </EmptyContent>
        </Empty>
      )}
      <NflSeasonLinks pathname="/" />
      <NflSourceControls season={season} />
    </div>
  );
}

/** Await request inputs and all database work only beneath a page's Suspense. */
export async function NflDataBoundary({
  searchParams,
  title,
  contentTestId = "nfl-content",
  children,
}: NflPageProps & {
  title?: string;
  contentTestId?: string;
  children: (dataset: NflDataset) => ReactNode | Promise<ReactNode>;
}) {
  // Keep this outside the error handler: Next's prerender interrupt must propagate.
  await connection();
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    } else if (value !== undefined) {
      params.append(key, value);
    }
  }

  let season: number | undefined;
  try {
    season = parseNflSeason(params);
  } catch {
    notFound();
  }

  let dataset: NflDataset | null;
  try {
    dataset = await getNflDataset(season);
  } catch {
    // Never serialize a driver error, credentials, SQL, or connection details.
    return <NflUnavailable failed title={title} season={season} />;
  }
  if (!dataset)
    return <NflUnavailable failed={false} title={title} season={season} />;

  // Outside the catch so child notFound() and framework interrupts propagate.
  return <div data-testid={contentTestId}>{await children(dataset)}</div>;
}
