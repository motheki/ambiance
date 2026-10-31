/* eslint-disable @next/next/no-html-link-for-pages -- Recovery must discard retained same-path not-found state, including invalid season queries. */
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";

export default function NotFound() {
  return (
    <section data-testid="nfl-not-found" className="py-12">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1>Page, player, or season not found.</h1>
          </EmptyTitle>
          <EmptyDescription>
            That page or player is not in the selected public dataset, or the
            season query is invalid. Supported seasons are 2025 and 2026; use a
            single four-digit season value. We do not substitute another player
            or season.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <a href="/" className={buttonVariants()}>
            Back to NFL explorer
          </a>
          <div className="flex flex-wrap justify-center gap-3">
            <a
              href="/?season=2025"
              className={buttonVariants({ variant: "outline" })}
            >
              2025 season
            </a>
            <a
              href="/?season=2026"
              className={buttonVariants({ variant: "outline" })}
            >
              2026 season
            </a>
            <a href="/sources" className={buttonVariants({ variant: "ghost" })}>
              Data sources
            </a>
          </div>
        </EmptyContent>
      </Empty>
    </section>
  );
}
