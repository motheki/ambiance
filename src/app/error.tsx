"use client";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section
      role="alert"
      className="mx-auto max-w-xl rounded-xl border bg-card p-8"
    >
      <p className="text-xs uppercase tracking-widest text-destructive">
        Connection interrupted
      </p>
      <h1 className="mt-3 text-2xl font-semibold">
        The board could not be loaded.
      </h1>
      <p className="my-5 text-sm leading-6 text-muted-foreground">
        Your saved draft has not been reset. Check your connection and
        MotherDuck configuration, then try again. No substitute data is
        displayed.
      </p>
      <div className="flex gap-3">
        <Button onClick={reset}>Try again</Button>
        <Link
          href="/methodology"
          className={buttonVariants({ variant: "outline" })}
        >
          Read methodology
        </Link>
      </div>
    </section>
  );
}
