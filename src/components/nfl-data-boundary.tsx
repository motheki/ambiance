import "server-only";
import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getNflDirectory } from "@/lib/nfl-server";
import type { NflDirectory } from "@/lib/nfl-types";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { NoData, PageHeading } from "@/components/nfl-shared";
import { seasonValue } from "@/components/nfl-ui";
export { NflLoading } from "@/components/nfl-shared";
export type NflPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export async function readSeason(searchParams: NflPageProps["searchParams"]) {
  await connection();
  const query = await searchParams;
  try {
    return seasonValue(query.season, new Date().getUTCFullYear());
  } catch {
    notFound();
  }
}
export function NflUnavailable({
  title = "Statistics unavailable",
}: {
  title?: string;
}) {
  return (
    <section className="flex flex-col gap-6" data-testid="nfl-data-error">
      <PageHeading title={title} />
      <Alert>
        <AlertTitle>Data is temporarily unavailable</AlertTitle>
        <AlertDescription>Please try again shortly.</AlertDescription>
      </Alert>
    </section>
  );
}
export async function NflDataBoundary({
  searchParams,
  title,
  children,
  contentTestId = "nfl-content",
  kind = "games",
}: NflPageProps & {
  title: string;
  children: (dataset: NflDirectory) => ReactNode;
  contentTestId?: string;
  kind?: "teams" | "games";
}) {
  const season = await readSeason(searchParams);
  let dataset: NflDirectory | null;
  try {
    dataset = await getNflDirectory(season, kind);
  } catch {
    return <NflUnavailable title={title} />;
  }
  if (!dataset)
    return (
      <>
        <PageHeading title={title} />
        <NoData
          title="No season data available"
          detail="Try a different season when more records are available."
        />
      </>
    );
  return <div data-testid={contentTestId}>{children(dataset)}</div>;
}
