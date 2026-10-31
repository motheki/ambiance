"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { ArrowRight, Search } from "lucide-react";
import {
  QUESTION_METRICS,
  QUESTION_EXAMPLES,
} from "@/lib/nfl-question-catalog";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import { isNflQuestionResult } from "@/lib/nfl-question-types";
import type { NflQuestionResult } from "@/lib/nfl-question-types";
import { number, playerHref } from "@/components/nfl-ui";
import { NoData } from "@/components/nfl-shared";
import { ChartViewport } from "@/components/chart-viewport";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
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
          AbortSignal.timeout(30_000),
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
              : "Try a player name, a season leaderboard, or compare two players using one statistic.",
          );
          return;
        }
        throw new Error("Question unavailable");
      }
      if (!isNflQuestionResult(data)) throw new Error("Invalid answer");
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
            Find players, compare performances, or explore season leaders and
            advanced statistics.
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
                  Names, comparisons, counting stats, and advanced metrics ·
                  Regular season by default
                  {season
                    ? ` · Defaults to ${season} unless you name a year`
                    : ""}
                </FieldDescription>
              </Field>
            </FieldGroup>
          </form>
          <Field>
            <FieldLabel htmlFor="question-statistic">
              Explore a statistic
            </FieldLabel>
            <NativeSelect
              id="question-statistic"
              value=""
              className="w-full sm:max-w-sm"
              disabled={pending}
              onChange={(event) => {
                const metric = QUESTION_METRICS.find(
                  (item) => item.key === event.target.value,
                );
                if (metric)
                  void ask(
                    `${metric.label} leaders${season ? ` in ${season}` : ""}`,
                  );
              }}
            >
              <NativeSelectOption value="" disabled>
                Choose from {QUESTION_METRICS.length} statistics
              </NativeSelectOption>
              {QUESTION_METRICS.map((metric) => (
                <NativeSelectOption key={metric.key} value={metric.key}>
                  {metric.label}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <div className="flex flex-wrap gap-2" aria-label="Example questions">
            {QUESTION_EXAMPLES.map((example) => (
              <Button
                key={example}
                className="h-auto min-h-11 max-w-full whitespace-normal py-2 text-left"
                variant="outline"
                size="sm"
                disabled={pending}
                onClick={() => void ask(example)}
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
      </Card>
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
        <Badge variant="secondary">
          {result.scope ?? `${result.season} · REG`}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">{result.explanation}</p>
      {result.kind === "players" ? (
        result.matches?.length ? (
          <ul className="grid gap-3 sm:grid-cols-2">
            {result.matches.map((player) => (
              <li key={player.playerId}>
                <Button
                  variant="outline"
                  className="h-auto min-h-11 w-full justify-start"
                  render={
                    <Link
                      transitionTypes={["nav-forward"]}
                      href={playerHref(player.playerId, player.season)}
                    />
                  }
                >
                  <span className="flex min-w-0 flex-col items-start py-2">
                    <span>{player.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {player.position} · {player.team ?? "Free agent"} ·{" "}
                      {player.season}
                    </span>
                  </span>
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <NoData
            title="No matching players"
            detail="Try a surname, initials, a full name, or another season."
          />
        )
      ) : result.rows.length ? (
        <>
          {result.rows.length > 1 && (
            <ChartViewport className="h-80 w-full">
              <QuestionChart
                rows={result.rows
                  .slice(0, 10)
                  .map(({ name, value }) => ({ name, value }))}
                label={result.metric.label}
              />
            </ChartViewport>
          )}
          <Table>
            <TableCaption>
              {result.metric.label} ·{" "}
              {result.scope ?? `${result.season} regular season`}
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
                      className="inline-flex min-h-11 items-center font-medium hover:underline"
                      transitionTypes={["nav-forward"]}
                      href={playerHref(
                        row.playerId,
                        row.season ?? result.season,
                      )}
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
