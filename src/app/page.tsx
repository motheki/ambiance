import { Suspense } from "react";
import { NflExplorer } from "@/components/nfl-explorer";
import {
  NflDataBoundary,
  NflLoading,
  type NflPageProps,
} from "@/components/nfl-data-boundary";

export default function NflPage({ searchParams }: NflPageProps) {
  return (
    <div data-testid="nfl-shell">
      <Suspense fallback={<NflLoading title="NFL explorer" />}>
        <NflDataBoundary searchParams={searchParams} title="NFL explorer">
          {(dataset) => <NflExplorer dataset={dataset} />}
        </NflDataBoundary>
      </Suspense>
    </div>
  );
}
