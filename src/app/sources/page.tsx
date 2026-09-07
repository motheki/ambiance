import type { Metadata } from "next";
import { Suspense } from "react";
import {
  PageHeading,
  BoardSkeleton,
  BoardUnavailable,
} from "@/components/board-primitives";
import { SourceAudit } from "@/components/source-audit";
import { loadBoard } from "@/lib/board-server";
import { BoardLoadError } from "@/components/board-load-error";
export const metadata: Metadata = { title: "Sources & audit" };
async function SourceData() {
  const result = await loadBoard();
  if (result.kind === "unreachable") return <BoardLoadError />;
  return result.kind === "ready" ? (
    <SourceAudit initialBoard={result.board} />
  ) : (
    <BoardUnavailable setup={result.kind === "setup"} />
  );
}
export default function SourcesPage() {
  return (
    <>
      <div data-testid="sources-shell">
        <PageHeading kind="sources" />
      </div>
      <Suspense fallback={<BoardSkeleton />}>
        <SourceData />
      </Suspense>
    </>
  );
}
