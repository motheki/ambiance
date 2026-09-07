import type { ReactNode } from "react";
import { Database, ArrowUpRight, ShieldCheck } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
} from "@/components/ui/empty";
import type { Position } from "@/lib/model";

export const panelClass = "rounded-xl border border-border bg-card";
export const selectClass =
  "h-10 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50";
export const fmt = (value: number | null | undefined) =>
  value == null ? "—" : value.toFixed(1);
export function ExternalLink({
  href,
  children,
}: {
  href?: string | null;
  children: ReactNode;
}) {
  let safe: string | undefined;
  try {
    const url = new URL(href ?? "");
    if (url.protocol === "https:") safe = url.href;
  } catch {
    /* An absent source is not a link. */
  }
  return safe ? (
    <a
      href={safe}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-primary underline underline-offset-4"
    >
      {children}
      <ArrowUpRight className="inline size-3 shrink-0" aria-hidden="true" />
      <span className="sr-only"> (opens in new tab)</span>
    </a>
  ) : (
    <span className="text-muted-foreground">{children} (link unavailable)</span>
  );
}
export function PositionTag({ pos }: { pos: Position }) {
  return (
    <Badge variant="secondary" className="min-w-9">
      {pos}
    </Badge>
  );
}
export function PageHeading({
  kind = "draft",
}: {
  kind?: "draft" | "sources" | "methodology";
}) {
  const titles = {
    draft: "Your edge on draft day.",
    sources: "Every pick. Every source.",
    methodology: "A board with a point of view.",
  };
  const descriptions = {
    draft: "A clearer board. A smarter roster. Make your next pick count.",
    sources:
      "The provenance, coverage, and limitations behind the board. Nothing hidden.",
    methodology:
      "Consensus meets positional value. Understand the numbers before you trust them.",
  };
  return (
    <section
      data-testid={`${kind === "sources" ? "source" : kind}-shell`}
      className="mb-7 flex flex-wrap items-end justify-between gap-5 py-1"
    >
      <div className="flex max-w-3xl flex-col items-start gap-3">
        <Badge variant="secondary">
          {kind === "draft" ? "THE DRAFT ROOM" : "THE RESEARCH DESK"}
        </Badge>
        <h1 className="text-3xl font-semibold leading-[1.1] tracking-[-0.045em] sm:text-4xl lg:text-5xl">
          {titles[kind]}
        </h1>
        <p className="max-w-xl text-base leading-7 text-muted-foreground">
          {descriptions[kind]}
        </p>
      </div>
      <div className="flex flex-col gap-3 pb-1">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          Your draft. Your decisions.
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge variant="outline">Redraft</Badge>
          <Badge variant="outline">Snake</Badge>
          <Badge variant="outline">Full PPR</Badge>
        </div>
      </div>
    </section>
  );
}
export function BoardSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading draft data"
      className="flex flex-col gap-6"
    >
      <span className="sr-only">Loading published board…</span>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[1, 2, 3, 4].map((n) => (
          <Skeleton key={n} className="h-24 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <Skeleton className="h-[440px] rounded-xl" />
        <Skeleton className="h-[440px] rounded-xl" />
      </div>
    </div>
  );
}
export function BoardUnavailable({ setup = false }: { setup?: boolean }) {
  return (
    <Card aria-labelledby="setup-title">
      <div className="grid items-center gap-6 md:grid-cols-[1.4fr_1fr]">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Database aria-hidden="true" />
            </EmptyMedia>
            <Badge variant="outline">
              {setup ? "Connection required" : "Awaiting publication"}
            </Badge>
            <EmptyTitle>
              <h2 id="setup-title">
                {setup ? "Connect your draft room." : "No published board yet."}
              </h2>
            </EmptyTitle>
            <EmptyDescription>
              {setup
                ? "The server-side MotherDuck connection is not configured. Ask the administrator to configure it to load the real board and privately save your draft. No demo players or mock rankings are shown."
                : "There is no published MotherDuck board snapshot yet. An administrator needs to complete an import and publish a board before drafting."}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
        <div className="flex flex-col gap-6">
          <CardHeader>
            <CardTitle>
              <h3>Before the first pick</h3>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="flex list-decimal flex-col gap-5 pl-5 text-sm leading-6 text-muted-foreground marker:text-primary">
              <li>Configure the server-side MotherDuck connection.</li>
              <li>
                Set{" "}
                <code className="break-all text-xs text-foreground">
                  AMBIANCE_MOTHERDUCK_TOKEN
                </code>{" "}
                with the host and database from <code>.env.example</code> in{" "}
                <code>.env.local</code>, then restart Next.js. Never expose the
                token to the browser.
              </li>
              <li>
                Build, validate, and explicitly apply a real board import. Follow{" "}
                <code className="text-foreground">README.md</code> and{" "}
                <code className="text-foreground">scripts/README.md</code>.
              </li>
            </ol>
          </CardContent>
        </div>
      </div>
    </Card>
  );
}
