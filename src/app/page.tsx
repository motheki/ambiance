import { Suspense } from "react";
import {
  PageHeading,
  BoardSkeleton,
  BoardUnavailable,
} from "@/components/board-primitives";
import { DraftBoard } from "@/components/draft-board";
import { loadBoard } from "@/lib/board-server";
import { BoardLoadError } from "@/components/board-load-error";

async function DraftData() {
  const result = await loadBoard();
  if (result.kind === "unreachable") return <BoardLoadError />;
  if (result.kind !== "ready")
    return <BoardUnavailable setup={result.kind === "setup"} />;
  return <DraftBoard initialBoard={result.board} />;
}
export default function DraftPage() {
  return (
    <>
      <PageHeading />
      <Suspense fallback={<BoardSkeleton />}>
        <DraftData />
      </Suspense>
    </>
  );
}
