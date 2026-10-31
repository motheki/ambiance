/* eslint-disable @next/next/no-html-link-for-pages -- Clear retained invalid-route state on recovery. */
import { buttonVariants } from "@/components/ui/button";
import {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "@/components/ui/empty";
export default function NotFound() {
  return (
    <section data-testid="nfl-not-found" className="py-12">
      <Empty>
        <EmptyHeader>
          <EmptyTitle>
            <h1>Not in the playbook.</h1>
          </EmptyTitle>
          <EmptyDescription>
            This page or season has no matching record. Try another search.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <a href="/" className={buttonVariants()}>
            Explore players
          </a>
        </EmptyContent>
      </Empty>
    </section>
  );
}
