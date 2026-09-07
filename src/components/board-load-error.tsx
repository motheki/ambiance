"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function BoardLoadError() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <section
      role="alert"
      className="rounded-xl border border-amber-200/25 bg-card p-7"
    >
      <p className="text-xs uppercase tracking-widest text-amber-200">
        Connection interrupted
      </p>
      <h2 className="mt-3 text-xl font-semibold">
        The published board could not be loaded.
      </h2>
      <p className="my-4 max-w-2xl text-sm leading-7 text-muted-foreground">
        Ask the administrator to check the server-side MotherDuck connection
        and configuration. Your saved draft has not been reset. No demo or
        substitute rankings are shown.
      </p>
      <Button
        disabled={pending}
        onClick={() => startTransition(() => router.refresh())}
      >
        {pending ? "Reconnecting…" : "Retry connection"}
      </Button>
    </section>
  );
}
