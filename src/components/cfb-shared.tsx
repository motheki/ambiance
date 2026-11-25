import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { PageHeader } from "@/components/layout/page-header";
import { PageSkeleton } from "@/components/layout/page-skeleton";
import { InfoTip } from "@/components/layout/info-tip";
import { cfbSeasonValue, retrievedText } from "@/components/cfb-ui";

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

/** A single query-string value, trimmed and bounded. */
export function param(value: string | string[] | undefined, max = 64): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function CfbLoading({ title, header = true }: { title: string; header?: boolean }) {
  return (
    <div data-testid="cfb-loading">
      <PageSkeleton label={`Loading ${title}`} header={header} />
    </div>
  );
}

export function CfbUnavailable({ title }: { title: string }) {
  return (
    <section className="flex flex-col gap-4" data-testid="cfb-data-error">
      <PageHeader title={title} />
      <Alert>
        <AlertTitle>Data is temporarily unavailable</AlertTitle>
        <AlertDescription>Please try again shortly.</AlertDescription>
      </Alert>
    </section>
  );
}

export function CfbEmpty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>;
}

/**
 * Where a college page's numbers came from, as one quiet line: the source and
 * retrieval time, with page-specific caveats behind the info button.
 */
export function CfbProvenance({
  retrievedAt,
  children,
}: {
  retrievedAt: number;
  children?: ReactNode;
}) {
  return (
    <p
      data-testid="cfb-provenance"
      className="flex flex-wrap items-center gap-x-1 text-xs text-muted-foreground"
    >
      <span>
        Source: sportsdataverse (ESPN, cfbfastR) · Retrieved{" "}
        <time dateTime={new Date(retrievedAt).toISOString()}>{retrievedText(retrievedAt)}</time>
      </span>
      <InfoTip label="About this data">
        <span className="flex flex-col gap-2">
          {children && <span>{children}</span>}
          <span>
            ESPN box scores, rosters and rankings, with cfbfastR / CollegeFootballData release data
            for schedules and conference membership. A dash means unavailable, not zero.
          </span>
        </span>
      </InfoTip>
    </p>
  );
}
