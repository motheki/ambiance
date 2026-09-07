import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeading, BoardUnavailable } from "@/components/board-primitives";
import { Methodology, BoardAssumptions } from "@/components/methodology";
import { Skeleton } from "@/components/ui/skeleton";
import { loadBoard } from "@/lib/board-server";
import { BoardLoadError } from "@/components/board-load-error";
export const metadata: Metadata = { title: "Methodology" };
async function Assumptions() {
  const result = await loadBoard();
  if (result.kind === "unreachable")
    return (
      <div className="mt-6">
        <BoardLoadError />
      </div>
    );
  return result.kind === "ready" ? (
    <BoardAssumptions board={result.board} />
  ) : (
    <div className="mt-6">
      <BoardUnavailable setup={result.kind === "setup"} />
    </div>
  );
}
export default function MethodologyPage() {
  return (
    <>
      <PageHeading kind="methodology" />
      <Methodology />
      <Suspense fallback={<Skeleton className="mt-6 h-52 rounded-xl" />}>
        <Assumptions />
      </Suspense>
    </>
  );
}
