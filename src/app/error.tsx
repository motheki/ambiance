"use client";

import Link from "next/link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section
      data-testid="nfl-route-error"
      className="mx-auto flex max-w-xl flex-col gap-6 py-12"
    >
      <h1 className="text-3xl font-semibold tracking-tight">
        NFL data could not be displayed.
      </h1>
      <Alert variant="destructive">
        <AlertTitle>Please try again</AlertTitle>
        <AlertDescription>
          This page is temporarily unavailable. No substitute statistics are
          displayed. You can retry or read about the public data sources and
          methodology.
        </AlertDescription>
      </Alert>
      <div className="flex flex-wrap gap-3">
        <Button onClick={reset}>Try again</Button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          NFL explorer
        </Link>
        <Link
          href="/sources"
          className={buttonVariants({ variant: "outline" })}
        >
          Data sources
        </Link>
        <Link
          href="/methodology"
          className={buttonVariants({ variant: "ghost" })}
        >
          Methodology
        </Link>
      </div>
    </section>
  );
}
