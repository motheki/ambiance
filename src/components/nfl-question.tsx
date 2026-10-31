"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, Search } from "lucide-react";
import type { NflQuestionResult } from "@/lib/nfl-question-types";
import { number, playerHref } from "@/components/nfl-ui";
import { NoData } from "@/components/nfl-shared";
import { SourceNotes } from "@/components/nfl-sources";
import { ChartViewport } from "@/components/chart-viewport";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from "@/components/ui/input-group";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableHeader,
  TableHead,
  TableRow,
  TableBody,
  TableCell,
  TableCaption,
} from "@/components/ui/table";

const QuestionChart = dynamic(() => import("@/components/nfl-question-chart"), {
  ssr: false,
  loading: () => (
    <Skeleton className="h-72 w-full" aria-label="Loading comparison chart" />
  ),
});

export function NflQuestion({ season }: { season?: number }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState<NflQuestionResult | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function ask(text: string) {
    if (!text.trim()) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setQuestion(text);
    setPending(true);
    setError(null);
    setInvalid(false);
    setResult(null);
    const params = new URLSearchParams({ question: text.trim() });
    if (season !== undefined) params.set("season", String(season));
    try {
      const response = await fetch(`/api/nfl/ask?${params}`, {
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(20_000),
        ]),
        headers: { Accept: "application/json" },
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (response.status === 400) {
          setInvalid(true);
          setError(
            typeof data.message === "string"
              ? data.message
              : "Try a player name or season leader question for passing, rushing, or receiving yards and touchdowns.",
          );
          return;
        }
        throw new Error("Question unavailable");
      }
      if (
        !Array.isArray(data.rows) ||
        typeof data.title !== "string" ||
        typeof data.metric?.label !== "string" ||
        !Number.isInteger(data.season) ||
        typeof data.explanation !== "string" ||
        !Array.isArray(data.sources) ||
        data.rows.some(
          (row: NflQuestionResult["rows"][number]) =>
            !row ||
            typeof row.playerId !== "string" ||
            typeof row.name !== "string" ||
            !Number.isFinite(row.value),
        )
      ) {
        throw new Error("Invalid answer");
      }
      setResult(data as NflQuestionResult);
    } catch {
      if (!controller.signal.aborted)
        setError("Statistics are temporarily unavailable. Please try again.");
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <section
      aria-label="Ask a football question"
      className="flex flex-col gap-5"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>What do you want to know?</h2>
          </CardTitle>
          <CardDescription>
            Ask about a player or find the season’s leaders.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <form onSubmit={submit}>
            <FieldGroup>
              <Field data-invalid={invalid || undefined}>
                <FieldLabel htmlFor="football-question">
                  Your football question
                </FieldLabel>
                <InputGroup>
                  <InputGroupAddon>
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                  <InputGroupInput
                    id="football-question"
                    value={question}
                    onChange={(event) => {
                      setQuestion(event.target.value);
                      setInvalid(false);
                    }}
                    placeholder={`Who had the most passing yards${season ? ` in ${season}` : ""}?`}
                    maxLength={200}
                    required
                    autoComplete="off"
                    aria-invalid={invalid || undefined}
                    aria-describedby="question-help"
                    aria-controls="football-answer"
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupButton
                      type="submit"
                      variant="default"
                      size="sm"
                      disabled={pending || !question.trim()}
                    >
                      {pending ? "Searching…" : "Ask"}
                      <ArrowRight data-icon="inline-end" />
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
                <FieldDescription id="question-help">
                  Passing, rushing, and receiving yards or touchdowns · Regular
                  season
                  {season
                    ? ` · Defaults to ${season} unless you name a year`
                    : ""}
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
          <div className="flex flex-wrap gap-2" aria-label="Example questions">
            {[
              "Passing yards leaders",
              "Rushing touchdowns leaders",
              "Receiving yards leaders",
            ].map((example) => (
              <Button
                key={example}
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() =>
                  void ask(`${example}${season ? ` in ${season}` : ""}`)
                }
              >
                {example}
                <ArrowRight data-icon="inline-end" />
              </Button>
            ))}
          </div>
          <div
            id="football-answer"
            aria-busy={pending}
            className="flex flex-col gap-5"
          >
            {pending && (
              <>
                <p role="status" className="text-sm text-muted-foreground">
                  Looking up published statistics…
                </p>
                <Skeleton className="h-40 w-full" />
              </>
            )}
            {error && (
              <Alert>
                <AlertTitle>
                  {invalid
                    ? "Try a more specific question"
                    : "Answer unavailable"}
                </AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            {result && <QuestionAnswer result={result} />}
          </div>
        </CardContent>
        <CardFooter>
          <p className="text-xs text-muted-foreground">
            Answers come from imported records.{" "}
            <Link href="/methodology" className="underline underline-offset-4">
              How it works
            </Link>
          </p>
        </CardFooter>
      </Card>
      {result && <SourceNotes sources={result.sources} />}
    </section>
  );
}

export function QuestionAnswer({ result }: { result: NflQuestionResult }) {
  return (
    <section aria-label="Question result" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-xl font-semibold" aria-live="polite">
          {result.title}
        </h3>
        <Badge variant="secondary">{result.season} · REG</Badge>
      </div>
      <p className="text-sm text-muted-foreground">{result.explanation}</p>
      {result.rows.length ? (
        <>
          {result.rows.length > 1 && (
            <ChartViewport className="h-80 w-full">
              <QuestionChart
                rows={result.rows.map(({ name, value }) => ({ name, value }))}
                label={result.metric.label}
              />
            </ChartViewport>
          )}
          <Table>
            <TableCaption>
              {result.metric.label} · {result.season} regular season · Imported
              records
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Player</TableHead>
                <TableHead>Team</TableHead>
                <TableHead>Position</TableHead>
                <TableHead className="text-right">
                  {result.metric.label}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {result.rows.map((row) => (
                <TableRow key={row.playerId}>
                  <TableCell className="tabular-nums">{row.rank}</TableCell>
                  <TableCell>
                    <Link
                      className="font-medium hover:underline"
                      href={playerHref(row.playerId, result.season)}
                    >
                      {row.name}
                    </Link>
                  </TableCell>
                  <TableCell>{row.team ?? "—"}</TableCell>
                  <TableCell>{row.position || "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {number(row.value)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      ) : (
        <NoData
          title="No matching statistics"
          detail="Try another year or the player’s full name. Coverage varies by season."
        />
      )}
    </section>
  );
}
